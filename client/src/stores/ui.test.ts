import { beforeEach, expect, it } from "vitest";

import { useUi } from "./ui";

beforeEach(() => useUi.setState(useUi.getInitialState()));

it.each(["full", "split"] as const)("opens a DM from the %s call view", (view) => {
  const ui = useUi.getState();
  ui.setCallView(view);
  ui.setNavOpen(true);
  ui.showChat();

  expect(useUi.getState()).toMatchObject({
    view: "chat",
    homeTab: "chats",
    callView: "minimized",
    navOpen: false,
  });
});

it("returns from the friends list to the call with chat visible", () => {
  const ui = useUi.getState();
  ui.showFriends();
  ui.setNavOpen(true);
  ui.showCall();

  expect(useUi.getState()).toMatchObject({
    view: "chat",
    homeTab: "chats",
    callView: "split",
    navOpen: false,
  });
});

it("keeps the chat member panel preference across call layout changes", () => {
  const ui = useUi.getState();
  ui.toggleMembers();
  ui.showCall();
  ui.setCallView("full");
  ui.setCallView("split");
  ui.setCallView("minimized");

  expect(useUi.getState().membersOpen).toBe(false);
});
