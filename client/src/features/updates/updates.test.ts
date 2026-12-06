import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";

import { invoke } from "../../platform/desktop";
import { ElectronUpdate as Update } from "./electronUpdate";
import { useDesktopUpdates } from "./updates";

vi.mock("../../platform", () => ({ platform: { kind: "desktop" } }));
vi.mock("../../platform/desktop", () => ({ invoke: vi.fn(), listen: vi.fn(), isDesktop: true }));

const metadata = { currentVersion: "0.1.0", version: "0.1.1", body: null };

function feeds(offers: Record<string, boolean>, buildChannel = "stable") {
  vi.mocked(invoke).mockImplementation((command, args) => {
    if (command === "update_channel") return Promise.resolve(buildChannel);
    if (command === "check_update") {
      const { channel } = args as { channel: string };
      return Promise.resolve(offers[channel] ? metadata : null);
    }
    return Promise.reject(new Error(`Unexpected command ${command}`));
  });
}

function checks() {
  return vi.mocked(invoke).mock.calls.filter(([command]) => command === "check_update");
}

describe("desktop updates", () => {
  let download: MockInstance<Update["downloadAndInstall"]>;
  let close: MockInstance<Update["close"]>;

  beforeEach(() => {
    vi.clearAllMocks();
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    download = vi.spyOn(Update.prototype, "downloadAndInstall").mockResolvedValue();
    close = vi.spyOn(Update.prototype, "close").mockResolvedValue();
    useDesktopUpdates.setState({ status: { kind: "idle" }, channel: null, buildChannel: null });
    feeds({ stable: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not download after a check or after choosing Later", async () => {
    const { checkForUpdate, dismiss, install } = useDesktopUpdates.getState();

    await Promise.all([checkForUpdate(true), checkForUpdate(true)]);
    expect(checks()).toHaveLength(1);
    expect(useDesktopUpdates.getState().status.kind).toBe("available");
    expect(download).not.toHaveBeenCalled();

    dismiss();
    await install();
    expect(download).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });

  it("installs once after consent and reports that restart is ready", async () => {
    const { checkForUpdate, install } = useDesktopUpdates.getState();

    await checkForUpdate();
    await Promise.all([install(), install()]);

    expect(download).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(useDesktopUpdates.getState().status.kind).toBe("installed");
  });

  it("lets the user check again after an install fails", async () => {
    download.mockRejectedValueOnce(new Error("invalid signature"));
    const { checkForUpdate, install } = useDesktopUpdates.getState();

    await checkForUpdate();
    await install();
    expect(close).toHaveBeenCalledOnce();
    expect(useDesktopUpdates.getState().status.kind).toBe("failed");

    await checkForUpdate();
    expect(useDesktopUpdates.getState().status.kind).toBe("available");
  });

  it("checks the build's channel until the user picks another, then remembers it", async () => {
    feeds({ nightly: true }, "nightly");
    await useDesktopUpdates.getState().checkForUpdate();
    expect(checks().at(-1)?.[1]).toMatchObject({ channel: "nightly" });
    expect(useDesktopUpdates.getState().status.kind).toBe("available");

    useDesktopUpdates.getState().setChannel("stable");
    await vi.waitFor(() => {
      expect(useDesktopUpdates.getState().status.kind).toBe("current");
    });
    expect(checks().at(-1)?.[1]).toMatchObject({ channel: "stable" });
    expect(close).toHaveBeenCalledOnce();

    useDesktopUpdates.setState({ status: { kind: "idle" }, channel: null });
    await useDesktopUpdates.getState().checkForUpdate();
    expect(checks().at(-1)?.[1]).toMatchObject({ channel: "stable" });
  });

  it("drops the answer of a check that a channel switch replaced", async () => {
    let answerStable: (value: typeof metadata) => void = () => {};
    vi.mocked(invoke).mockImplementation((command, args) => {
      if (command === "update_channel") return Promise.resolve("stable");
      const { channel } = args as { channel: string };
      if (channel === "stable") return new Promise((resolve) => (answerStable = resolve));
      return Promise.resolve(null);
    });

    const first = useDesktopUpdates.getState().checkForUpdate();
    await vi.waitFor(() => {
      expect(checks()).toHaveLength(1);
    });
    useDesktopUpdates.getState().setChannel("nightly");
    await vi.waitFor(() => {
      expect(useDesktopUpdates.getState().status.kind).toBe("current");
    });

    answerStable(metadata);
    await first;
    expect(useDesktopUpdates.getState().status.kind).toBe("current");
    expect(close).toHaveBeenCalledOnce();
  });

  it("reports an empty channel instead of failing", async () => {
    vi.mocked(invoke).mockImplementation((command) => {
      if (command === "update_channel") return Promise.resolve("nightly");
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject("no-release");
    });

    await useDesktopUpdates.getState().checkForUpdate();
    expect(useDesktopUpdates.getState().status).toEqual({ kind: "current", empty: true });
  });
});
