import { createPublicKey, verify } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { app, net } from "electron";
import updater from "electron-updater";

const { autoUpdater } = updater;

export const PROGRESS_EVENT = "updates://progress";
const CHECK_TIMEOUT_MS = 15_000;
const UPDATE_KEY = createPublicKey({
  key: Buffer.from("MCowBQYDK2VwAyEAWYyedRcTpJ5N0stjfD1spu/jvl/8FOIkeK5nxiw2wqI=", "base64"),
  format: "der",
  type: "spki",
});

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
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("update check timed out")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function updateFileUrl(info, releases) {
  const url = info?.files?.[0]?.url;
  if (typeof url !== "string" || !url.startsWith(`${releases}/download/`))
    throw new Error("Update file is not from this app's releases.");
  return url;
}

async function verifyDownload(file, url) {
  const res = await net.fetch(`${url}.sig`);
  if (!res.ok) throw new Error("Update signature is missing.");
  const sig = Buffer.from((await res.text()).trim(), "base64");
  if (!verify(null, readFileSync(file), UPDATE_KEY, sig))
    throw new Error("Update signature is invalid.");
}

export function updaterCommands(emit) {
  const feed = app.isPackaged ? buildFeed() : null;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;
  autoUpdater.on("download-progress", (p) => {
    emit(PROGRESS_EVENT, { transferred: p.transferred, total: p.total });
  });

  let available = null;
  let verified = false;
  let installerRan = false;
  let downloading = null;
  let checking = Promise.resolve();

  async function check(channel) {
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
    available = null;
    verified = false;
    let result;
    try {
      result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS);
    } catch (e) {
      if (
        e?.code === "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND" ||
        e?.statusCode === 404 ||
        /\b404\b/.test(String(e?.message))
      )
        return { noRelease: true };
      throw e;
    }
    if (!result?.isUpdateAvailable) return null;
    available = updateFileUrl(result.updateInfo, releases);
    const notes = result.updateInfo.releaseNotes;
    return {
      currentVersion: app.getVersion(),
      version: result.updateInfo.version,
      body: typeof notes === "string" ? notes : null,
    };
  }

  function needFeed() {
    if (!feed) throw new Error("This build has no update feed.");
    return feed;
  }

  return {
    update_channel: () => needFeed().channel,
    check_update: ({ channel }) => {
      const run = checking.catch(() => {}).then(() => check(channel));
      checking = run;
      return run;
    },
    update_install: async () => {
      if (!available) throw new Error("No update to install. Check again.");
      const url = available;
      downloading ??= autoUpdater
        .downloadUpdate()
        .then(async ([file]) => {
          try {
            await verifyDownload(file, url);
            verified = true;
          } catch (e) {
            rmSync(file, { force: true });
            throw e;
          }
        })
        .finally(() => {
          downloading = null;
        });
      await downloading;
      return null;
    },
    update_restart: () =>
      new Promise((resolve, reject) => {
        if (!verified) {
          reject(new Error("No verified update to install."));
          return;
        }
        const done = () => {
          clearTimeout(timer);
          app.off("before-quit", quitting);
          autoUpdater.off("error", installFailed);
        };
        const quitting = () => {
          done();
          resolve(null);
        };
        const failed = () => {
          done();
          app.requestSingleInstanceLock();
          reject(new Error("Couldn't restart to install the update."));
        };
        const installFailed = () => {
          installerRan = false;
          failed();
        };
        const timer = setTimeout(failed, 3000);
        app.once("before-quit", quitting);
        autoUpdater.once("error", installFailed);
        app.releaseSingleInstanceLock();
        // WARN: never run the installer twice; on Linux the second run deletes the updated AppImage.
        if (installerRan) {
          app.quit();
          return;
        }
        installerRan = true;
        autoUpdater.quitAndInstall(true, true);
      }),
  };
}
