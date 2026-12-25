import { describe, expect, it } from "vitest";

import { electronAppBundle } from "./sign-mac.mjs";

describe("electronAppBundle", () => {
  it("walks from the Electron binary to the .app bundle", () => {
    expect(
      electronAppBundle("/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"),
    ).toBe("/repo/node_modules/electron/dist/Electron.app");
  });
});
