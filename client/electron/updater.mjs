import { readFileSync } from "node:fs";
import path from "node:path";

import { app } from "electron";
import updater from "electron-updater";

const { autoUpdater } = updater;

export const PROGRESS_EVENT = "updates://progress";
const NO_RELEASE = "no-release";
const CHECK_TIMEOUT_MS = 15_000;

function buildFeed() {
  try {
    const pkg = JSON.parse(readFileSync(path.join(app.getAppPath(), "package.json"), "utf8"));
    const { releases, channel } = pkg.riftnetUpdates ?? {};
    if (
      typeof releases !== "string" ||
      !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases$/.test(releases)
    )
      return null;
    if (channel !== "stable" && channel !== "nightly") return null;
    return { releases, channel };
  } catch {
    return null;
  }
}

function feedUrl(releases, channel) {
  return channel === "nightly" ? `${releases}/download/update-feed` : `${releases}/latest/download`;
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("update check timed out")), ms)),
  ]);
}

export function updaterCommands(emit) {
  const feed = app.isPackaged ? buildFeed() : null;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;
  autoUpdater.on("download-progress", (p) => {
    emit(PROGRESS_EVENT, { transferred: p.transferred, total: p.total });
  });

  let available = false;
  let downloading = null;

  function needFeed() {
    if (!feed) throw new Error("This build has no update feed.");
    return feed;
  }

  return {
    update_channel: () => needFeed().channel,
    check_update: async ({ channel }) => {
      if (channel !== "stable" && channel !== "nightly")
        throw new Error(`Unknown update channel: ${channel}`);
      const { releases } = needFeed();
      // WARN: switching channel may install a lower version (nightly 0.0.3-nightly.x → stable 0.0.2).
      const currentIsNightly = app.getVersion().includes("-nightly");
      autoUpdater.allowDowngrade = currentIsNightly !== (channel === "nightly");
      autoUpdater.allowPrerelease = channel === "nightly";
      autoUpdater.setFeedURL({
        provider: "generic",
        url: feedUrl(releases, channel),
        channel: channel === "nightly" ? "nightly" : "latest",
      });
      available = false;
      let result;
      try {
        result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS);
      } catch (e) {
        if (e?.statusCode === 404 || /\b404\b/.test(String(e?.message))) throw NO_RELEASE;
        throw e;
      }
      if (!result?.isUpdateAvailable) return null;
      available = true;
      const notes = result.updateInfo.releaseNotes;
      return {
        currentVersion: app.getVersion(),
        version: result.updateInfo.version,
        body: typeof notes === "string" ? notes : null,
      };
    },
    update_install: async () => {
      if (!available) throw new Error("No update to install. Check again.");
      downloading ??= autoUpdater.downloadUpdate().finally(() => {
        downloading = null;
      });
      await downloading;
      return null;
    },
    update_restart: () => {
      setImmediate(() => {
        autoUpdater.quitAndInstall(false, true);
      });
      return null;
    },
  };
}
