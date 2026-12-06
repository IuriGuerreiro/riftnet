import { execFileSync } from "node:child_process";
import { createPrivateKey, sign } from "node:crypto";
import { createRequire } from "node:module";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..", "..");
const client = path.join(root, "client");
const pkg = JSON.parse(readFileSync(path.join(client, "package.json"), "utf8"));
const STABLE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const FEED_TAG = "update-feed";

const targets = {
  win: {
    flag: "--win",
    target: "nsis",
    asset: (p) => `${p}-windows-x64-setup.exe`,
    feed: (c) => `${c}.yml`,
  },
  linux: {
    flag: "--linux",
    target: "AppImage",
    asset: (p) => `${p}-linux-x86_64.AppImage`,
    feed: (c) => `${c}-linux.yml`,
  },
};

function need(name, value) {
  if (!value?.trim()) throw new Error(`Set ${name}.`);
  return value.trim();
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

export function nightlyVersion(stable, date, run) {
  const match = STABLE.exec(stable);
  if (!match) throw new Error(`Expected a stable major.minor.patch version, got ${stable}.`);
  const [, major, minor, patch] = match;
  return `${major}.${minor}.${Number(patch) + 1}-nightly.${date}.${run}`;
}

function releasesUrl() {
  const repo = need("GITHUB_REPOSITORY", process.env.GITHUB_REPOSITORY);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("GITHUB_REPOSITORY must be owner/name.");
  return `https://github.com/${repo}/releases`;
}

function absolutize(feedFile, base) {
  const text = readFileSync(feedFile, "utf8").replace(
    /^(\s*-?\s*(?:url|path): )(\S+)$/gm,
    (_, key, file) => `${key}${base}/${file.replace(/^['"]|['"]$/g, "")}`,
  );
  writeFileSync(feedFile, text);
}

function pack() {
  const channel = need("--channel", arg("channel"));
  if (channel !== "stable" && channel !== "nightly")
    throw new Error("--channel is stable or nightly.");
  const platform = need("--platform", arg("platform"));
  const t = targets[platform];
  if (!t) throw new Error("--platform is win or linux.");
  const version = channel === "stable" ? pkg.version : need("--version", arg("version"));
  if (channel === "stable" && !STABLE.test(version))
    throw new Error("Stable releases need major.minor.patch.");
  const out = path.resolve(need("--out", arg("out")));
  const signingKey = createPrivateKey(
    need("RIFTNET_UPDATE_SIGNING_KEY", process.env.RIFTNET_UPDATE_SIGNING_KEY),
  );

  const releases = releasesUrl();
  const prefix = channel === "nightly" ? "riftnet-nightly" : "riftnet";
  const feedChannel = channel === "nightly" ? "nightly" : "latest";
  const asset = t.asset(prefix);
  const feedBase =
    channel === "nightly" ? `${releases}/download/${FEED_TAG}` : `${releases}/latest/download`;
  const overrides = [
    `-c.extraMetadata.version=${version}`,
    `-c.extraMetadata.riftnetUpdates.releases=${releases}`,
    `-c.extraMetadata.riftnetUpdates.channel=${channel}`,
    "-c.publish.provider=generic",
    `-c.publish.url=${feedBase}`,
    `-c.publish.channel=${feedChannel}`,
    `-c.${platform === "win" ? "nsis" : "appImage"}.artifactName=${asset}`,
  ];
  if (process.env.RELEASE_NOTES?.trim())
    overrides.push(`-c.releaseInfo.releaseNotes=${process.env.RELEASE_NOTES.trim()}`);
  const cli = createRequire(path.join(client, "package.json")).resolve("electron-builder/cli.js");
  execFileSync(process.execPath, [cli, t.flag, t.target, "--publish", "never", ...overrides], {
    cwd: client,
    stdio: "inherit",
  });

  const dist = path.join(client, "release");
  const feed = t.feed(feedChannel);
  mkdirSync(out, { recursive: true });
  for (const file of [asset, feed]) {
    const from = path.join(dist, file);
    if (!existsSync(from) || !statSync(from).size) throw new Error(`Missing build output: ${file}`);
    copyFileSync(from, path.join(out, file));
  }
  const blockmap = path.join(dist, `${asset}.blockmap`);
  if (existsSync(blockmap)) copyFileSync(blockmap, path.join(out, `${asset}.blockmap`));
  const signature = sign(null, readFileSync(path.join(out, asset)), signingKey);
  writeFileSync(path.join(out, `${asset}.sig`), signature.toString("base64"));
  const text = readFileSync(path.join(out, feed), "utf8");
  if (!text.includes(`version: ${version}`))
    throw new Error(`${feed} is not for version ${version}.`);
  const tag = channel === "nightly" ? need("--tag", arg("tag")) : `v${version}`;
  absolutize(path.join(out, feed), `${releases}/download/${tag}`);
  console.log(`${channel} ${platform} ${version} -> ${out}`);
}

const command = process.argv[2];
if (command === "version") {
  console.log(pkg.version);
} else if (command === "nightly-version") {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  console.log(
    nightlyVersion(pkg.version, date, need("GITHUB_RUN_NUMBER", process.env.GITHUB_RUN_NUMBER)),
  );
} else if (command === "pack") {
  pack();
} else {
  throw new Error("Expected version, nightly-version or pack.");
}
