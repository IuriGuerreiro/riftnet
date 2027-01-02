import { beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn(() => Promise.resolve(true)));

vi.mock("@/platform/desktop", () => ({
  isDesktop: true,
  invoke,
  listen: () => Promise.resolve(() => {}),
}));
vi.mock("./icon", () => ({ notificationIcon: () => Promise.resolve(null) }));

import { createOsDelivery } from "./deliver";
import { friendRequestNotification, type NotificationSpec } from "./policy";

const spec = (userId: string): NotificationSpec => friendRequestNotification(userId, "Ana", "full");

beforeEach(() => invoke.mockClear());

it("closes every desktop popup when it stops", async () => {
  const os = createOsDelivery(() => {});
  os.show(spec("2"), false);
  os.show(spec("3"), false);
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  invoke.mockClear();

  os.stop();

  expect(invoke.mock.calls).toEqual([
    ["notification_close", { tag: spec("2").tag }],
    ["notification_close", { tag: spec("3").tag }],
  ]);
});
