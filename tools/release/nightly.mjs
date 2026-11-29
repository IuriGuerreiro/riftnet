import { readFileSync, statSync, writeFileSync } from "node:fs";

const config = JSON.parse(
  readFileSync(new URL("../../client/src-tauri/tauri.conf.json", import.meta.url), "utf8"),
);
const { GITHUB_REPOSITORY: repo, TAURI_UPDATER_PUBLIC_KEY: pubkey } = process.env;
const releases = `https://github.com/${repo}/releases`;
const FEED_TAG = "update-feed";
const FEED_FILE = "nightly.json";

export const assetName = () => `${config.productName.toLowerCase()}-nightly-windows-x64-setup.exe`;

export function nightlyVersion(stable, date, run) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(stable);
  if (!match) throw new Error(`Expected a stable major.minor.patch version, got ${stable}.`);
  const [, major, minor, patch] = match;
  return `${major}.${minor}.${Number(patch) + 1}-nightly.${date}.${run}`;
}

function need(name, value) {
  if (!value?.trim()) throw new Error(`Set ${name}.`);
  return value.trim();
}

const command = process.argv[2];

if (command === "version") {
  const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  console.log(
    nightlyVersion(config.version, date, need("GITHUB_RUN_NUMBER", process.env.GITHUB_RUN_NUMBER)),
  );
} else if (command === "asset") {
  console.log(assetName());
} else if (command === "config") {
  need("GITHUB_REPOSITORY", repo);
  writeFileSync(
    process.argv[4],
    JSON.stringify({
      version: need("version argument", process.argv[3]),
      bundle: { createUpdaterArtifacts: true },
      plugins: {
        updater: {
          pubkey: need("TAURI_UPDATER_PUBLIC_KEY", pubkey),
          requireSignedVersion: true,
          endpoints: [`${releases}/download/${FEED_TAG}/${FEED_FILE}`],
        },
      },
    }),
  );
} else if (command === "manifest") {
  const [version, tag] = [
    need("version argument", process.argv[3]),
    need("tag argument", process.argv[4]),
  ];
  const asset = assetName();
  if (!statSync(asset).size) throw new Error(`Empty bundle: ${asset}`);
  const signature = readFileSync(`${asset}.sig`, "utf8").trim();
  const trusted = Buffer.from(signature, "base64").toString().split("\n")[2] ?? "";
  if (!trusted.split("\t").includes(`version:${version}`)) {
    throw new Error(`Expected a signature for version ${version}: ${asset}.sig`);
  }
  writeFileSync(
    FEED_FILE,
    JSON.stringify(
      {
        version,
        notes: `Nightly build ${version}`,
        pub_date: new Date().toISOString(),
        platforms: {
          "windows-x86_64": { signature, url: `${releases}/download/${tag}/${asset}` },
        },
      },
      null,
      2,
    ) + "\n",
  );
} else {
  throw new Error("Expected version, asset, config or manifest.");
}
