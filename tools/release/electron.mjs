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
    assets: (p) => [`${p}-windows-x64-setup.exe`],
    feed: (c) => `${c}.yml`,
    artifact: "nsis",
  },
  linux: {
    flag: "--linux",
    target: "AppImage",
    assets: (p) => [`${p}-linux-x86_64.AppImage`],
    feed: (c) => `${c}-linux.yml`,
    artifact: "appImage",
  },
  mac: {
    flag: "--mac",
    target: "dmg",
    extraTarget: "zip",
    assets: (p) => [`${p}-mac-arm64.zip`, `${p}-mac-arm64.dmg`],
    feed: (c) => `${c}-mac.yml`,
    artifact: "mac",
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
  if (!t) throw new Error("--platform is win, linux or mac.");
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
  const assets = t.assets(prefix);
  const feedBase =
    channel === "nightly" ? `${releases}/download/${FEED_TAG}` : `${releases}/latest/download`;
  const overrides = [
    `-c.extraMetadata.version=${version}`,
    `-c.extraMetadata.riftnetUpdates.releases=${releases}`,
    `-c.extraMetadata.riftnetUpdates.channel=${channel}`,
    "-c.publish.provider=generic",
    `-c.publish.url=${feedBase}`,
    `-c.publish.channel=${feedChannel}`,
    `-c.${t.artifact}.artifactName=${platform === "mac" ? `${prefix}-mac-arm64.\${ext}` : assets[0]}`,
  ];
  if (platform === "mac") overrides.push("-c.mac.identity=-");
  if (process.env.RELEASE_NOTES?.trim())
    overrides.push(`-c.releaseInfo.releaseNotes=${process.env.RELEASE_NOTES.trim()}`);
  const cli = createRequire(path.join(client, "package.json")).resolve("electron-builder/cli.js");
  const builderArgs = [cli, t.flag, t.target];
  if (t.extraTarget) builderArgs.push(t.extraTarget);
  if (platform === "mac") builderArgs.push("--arm64");
  execFileSync(process.execPath, [...builderArgs, "--publish", "never", ...overrides], {
    cwd: client,
    stdio: "inherit",
    env:
      platform === "mac" ? { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" } : process.env,
  });

  const dist = path.join(client, "release");
  const feed = t.feed(feedChannel);
  mkdirSync(out, { recursive: true });
  for (const file of [...assets, feed]) {
    const from = path.join(dist, file);
    if (!existsSync(from) || !statSync(from).size) throw new Error(`Missing build output: ${file}`);
    copyFileSync(from, path.join(out, file));
  }
  for (const asset of assets) {
    const blockmap = path.join(dist, `${asset}.blockmap`);
    if (existsSync(blockmap)) copyFileSync(blockmap, path.join(out, `${asset}.blockmap`));
    const signature = sign(null, readFileSync(path.join(out, asset)), signingKey);
    writeFileSync(path.join(out, `${asset}.sig`), signature.toString("base64"));
  }
  const text = readFileSync(path.join(out, feed), "utf8");
  if (!text.includes(`version: ${version}`))
    throw new Error(`${feed} is not for version ${version}.`);
  const tag = channel === "nightly" ? need("--tag", arg("tag")) : `v${version}`;
  absolutize(path.join(out, feed), `${releases}/download/${tag}`);
  if (platform === "mac") requireMacZipFirst(path.join(out, feed), assets[0]);
  console.log(`${channel} ${platform} ${version} -> ${out}`);
}

function requireMacZipFirst(feedFile, zipName) {
  const lines = readFileSync(feedFile, "utf8").split("\n");
  const filesAt = lines.findIndex((line) => line === "files:");
  if (filesAt < 0) throw new Error(`${feedFile} has no files list.`);
  let end = filesAt + 1;
  while (end < lines.length && lines[end].startsWith("  ")) end += 1;
  const entries = [];
  for (const line of lines.slice(filesAt + 1, end)) {
    if (line.startsWith("  - url: ")) entries.push([line]);
    else if (entries.length) entries.at(-1).push(line);
  }
  entries.sort(
    (left, right) => Number(right[0].includes(zipName)) - Number(left[0].includes(zipName)),
  );
  if (!entries[0]?.[0].endsWith(zipName))
    throw new Error(`${feedFile} must list ${zipName} first.`);
  const next = [...lines.slice(0, filesAt + 1), ...entries.flat(), ...lines.slice(end)];
  writeFileSync(feedFile, next.join("\n"));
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
