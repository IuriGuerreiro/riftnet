import { describe, expect, it } from "vitest";

import { getDraft, restoreDraft, saveDraft } from "./drafts";

describe("restoreDraft", () => {
  it("puts unsent text back when nothing new was typed", () => {
    saveDraft("a", "");
    expect(restoreDraft("a", "hello")).toBe("hello");
    expect(getDraft("a")).toBe("hello");
  });

  it("keeps text typed while the send was in flight", () => {
    saveDraft("b", "next");
    expect(restoreDraft("b", "hello")).toBe("hello\nnext");
    expect(getDraft("b")).toBe("hello\nnext");
  });

  it("keeps the new draft when only files failed to send", () => {
    saveDraft("c", "next");
    expect(restoreDraft("c", "")).toBe("next");
  });
});
