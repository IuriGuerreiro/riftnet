import { describe, expect, it } from "vitest";

import { changePasswordSchema, registerSchema } from "./auth";

const strong = "Aa1!Aa1!";

describe("registerSchema", () => {
  it("requires upper, lower, digit and symbol", () => {
    const email = "a@example.com";
    expect(registerSchema.safeParse({ email, password: strong.toLowerCase() }).success).toBe(false);
    expect(registerSchema.safeParse({ email, password: strong }).success).toBe(true);
  });
});

describe("changePasswordSchema", () => {
  const next = strong.repeat(2);
  const ok = { current: strong, next, confirm: next };

  it("accepts a valid change", () => {
    expect(changePasswordSchema.safeParse(ok).success).toBe(true);
  });

  it("rejects a mismatched confirmation", () => {
    const r = changePasswordSchema.safeParse({ ...ok, confirm: strong });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["confirm"]);
  });

  it("rejects reusing the current password", () => {
    expect(changePasswordSchema.safeParse({ current: next, next, confirm: next }).success).toBe(
      false,
    );
  });
});
