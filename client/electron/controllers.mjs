import path from "node:path";

import { loadNative } from "./native.mjs";

const HELPER_ARG = "--install-controller-driver";

// INVARIANT: the elevated copy of the app only installs the driver; it never opens a window or page.
export function runDriverHelper() {
  if (!process.argv.includes(HELPER_ARG)) return;
  process.exit((loadNative()?.padDriverInstallElevated?.() ?? 1) | 0);
}

function helperArgs() {
  return process.defaultApp ? `"${path.resolve(process.argv[1])}" ${HELPER_ARG}` : HELPER_ARG;
}

export function controllerCommands() {
  const native = process.windowsStore ? null : loadNative();
  const supported = process.arch === "x64" && native?.padDriverInstall !== undefined;
  let busy = false;

  async function once(job) {
    if (!supported) throw new Error("Controllers aren't supported on this system");
    if (busy) throw new Error("Controller setup is already running");
    busy = true;
    try {
      return await job();
    } finally {
      busy = false;
    }
  }

  return {
    controllers_status: () => ({ supported, driver: supported && native.padDriverInstalled() }),
    controllers_install: () => once(() => native.padDriverInstall(helperArgs())),
    controllers_test: () => once(() => native.padTest()),
  };
}
