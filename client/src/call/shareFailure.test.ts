import { describe, expect, it } from "vitest";

import { shareFailure } from "./shareFailure";

describe("shareFailure", () => {
  const cancelled = new DOMException("Invalid capture constraints", "AbortError");

  it("stays quiet when the person cancels", () => {
    expect(shareFailure(cancelled, null)).toBeNull();
    expect(shareFailure(new DOMException("", "NotAllowedError"), null)).toBeNull();
  });

  it("explains a missing system picker, which looks like a cancel", () => {
    expect(shareFailure(cancelled, "portal")).toContain("xdg-desktop-portal");
  });

  it("reports every other failure", () => {
    expect(shareFailure(cancelled, "capture")).toContain("couldn't read your screen");
    expect(shareFailure(new DOMException("", "NotReadableError"), null)).toContain(
      "Couldn't start",
    );
    expect(shareFailure(new Error("x"), null)).toContain("Couldn't start");
  });
});
