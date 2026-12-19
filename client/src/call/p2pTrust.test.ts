import { beforeEach, describe, expect, it } from "vitest";

import { isTrusted, p2pView, restoreTrust, useP2pTrust } from "./p2pTrust";

const ME = 1n;
const FRIEND = 2n;
const p2p = (requesterId: bigint, accepted: boolean) =>
  ({ p2p: { requesterId, requestId: 7n, accepted } }) as Parameters<typeof p2pView>[0];

describe("p2pView", () => {
  it("stays on the server without a request", () => {
    expect(p2pView(null, ME)).toEqual({ state: "server" });
    expect(p2pView({ p2p: undefined }, ME)).toEqual({ state: "server" });
  });

  it("tells the asker from the person asked", () => {
    expect(p2pView(p2p(ME, false), ME)).toEqual({ state: "asking", requestId: 7n });
    expect(p2pView(p2p(FRIEND, false), ME)).toEqual({ state: "asked", requestId: 7n });
  });

  it("is agreed only once accepted", () => {
    expect(p2pView(p2p(FRIEND, true), ME).state).toBe("agreed");
  });
});

describe("always allow", () => {
  beforeEach(() => useP2pTrust.setState({ trusted: [] }));

  it("is per friend and per account", () => {
    useP2pTrust.getState().setTrusted(ME, FRIEND, true);
    const { trusted } = useP2pTrust.getState();
    expect(isTrusted(trusted, ME, FRIEND)).toBe(true);
    expect(isTrusted(trusted, ME, 3n)).toBe(false);
    expect(isTrusted(trusted, FRIEND, ME)).toBe(false);
    expect(isTrusted(trusted, undefined, FRIEND)).toBe(false);
  });

  it("can be turned off", () => {
    const { setTrusted } = useP2pTrust.getState();
    setTrusted(ME, FRIEND, true);
    setTrusted(ME, FRIEND, true);
    setTrusted(ME, FRIEND, false);
    expect(useP2pTrust.getState().trusted).toEqual([]);
  });

  it("trusts nobody when saved data is broken", () => {
    expect(restoreTrust(undefined)).toEqual({ trusted: [] });
    expect(restoreTrust({ trusted: "everyone" })).toEqual({ trusted: [] });
    expect(restoreTrust({ trusted: ["1:2"] })).toEqual({ trusted: ["1:2"] });
  });
});
