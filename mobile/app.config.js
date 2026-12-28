const { version } = require("../client/package.json");

const match = /^(\d+)\.(\d{1,3})\.(\d{1,3})$/.exec(version);
if (!match) throw new Error(`Expected a major.minor.patch version, got ${version}.`);
const [major, minor, patch] = match.slice(1).map(Number);

// INVARIANT: must go up with every release, or Android refuses the update.
const versionCode = major * 1_000_000 + minor * 1_000 + patch;

module.exports = ({ config }) => ({
  ...config,
  version,
  android: { ...config.android, versionCode },
});
