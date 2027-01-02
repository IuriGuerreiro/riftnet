import path from "node:path";

import { adHocSignMacApp, findPackagedMacApp } from "./sign-mac.mjs";

if (process.platform === "darwin") {
  const appPath = findPackagedMacApp(path.join(import.meta.dirname, "..", "release"));
  adHocSignMacApp(appPath);
  console.log(`ad-hoc signed ${appPath}`);
}
