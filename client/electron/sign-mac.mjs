import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

// WARN: macOS UNNotification drops banners from linker-signed or unsigned apps.
export function adHocSignMacApp(appPath) {
  if (process.platform !== "darwin") return;
  if (!existsSync(appPath)) throw new Error(`macOS app bundle not found: ${appPath}`);
  const entitlements = path.join(import.meta.dirname, "..", "build", "entitlements.mac.plist");
  execFileSync(
    "codesign",
    [
      "--force",
      "--deep",
      "--options",
      "runtime",
      "--entitlements",
      entitlements,
      "--sign",
      "-",
      appPath,
    ],
    { stdio: "inherit" },
  );
}

export function electronAppBundle(electronBinary) {
  return path.resolve(electronBinary, "..", "..", "..");
}

export function findPackagedMacApp(releaseDir) {
  for (const name of ["mac-arm64", "mac", "mac-universal"]) {
    const appPath = path.join(releaseDir, name, "riftnet.app");
    if (existsSync(appPath)) return appPath;
  }
  throw new Error(`no packaged macOS app in ${releaseDir}`);
}
