# Friends and presence

## How it works

Open **Friends** in the sidebar to search for people by username, send or accept friend requests, and start DMs. Accepted friends and people you share a DM or group with can see your online status (Online, Idle, Do not disturb, or Offline).

You can also share what you are playing or streaming with accepted friends using a manual activity label:

- **Manual opt-in only:** Open your account menu at the bottom left and choose **Set activity**. Fill in **What are you playing?** (up to 100 characters) and choose **Share**. Activity always starts off on every new connection. Riftnet does not scan running processes on your computer.
- **Playing vs Streaming:** Friends see **Playing `<label>`**, and it switches automatically to **Streaming `<label>`** while you share your screen in a call.
- **Join call:** If you are in a call that a friend belongs to (and you are not Invisible), they see a **Join call** button next to your activity.
- **Privacy:** Only accepted friends see your activity. Setting your presence to **Invisible** hides your activity and disables **Join call**. Removing a friend revokes access.

## Verify friendships and presence

Use two accounts with usernames, no existing friendship, and no other active sessions on account B.

1. Sign in as both accounts in separate browser sessions. In **Friends**, search for account B and choose **Add**.
2. In session B, choose **Accept**. Confirm both accounts list each other as friends.
3. Log out of session B and sign back in. Confirm session A sees the status change live without reloading.

Protocol smoke checks: [tools/mock/src/smoke-friends.ts](../../tools/mock/src/smoke-friends.ts) and [tools/mock/src/smoke-presence.ts](../../tools/mock/src/smoke-presence.ts).

## Verify gaming activity and joining

1. Use two accepted friends, A and B, plus a third account C that shares a DM with A but is not a friend.
2. In A's account menu, choose **Set activity**, enter `Minecraft`, and choose **Share**. Within 10 seconds, B sees **Playing Minecraft**, and C sees no activity.
3. Start a DM call from A to B. Confirm B sees **Join call** beside A and can join through it.
4. Share A's screen. Confirm B sees **Streaming Minecraft** within 10 seconds, and that stopping the share returns it to **Playing Minecraft**.
5. Set A to **Invisible**. Confirm B loses the activity and Join button. Restore **Online**, then open **Change activity**, choose **Stop sharing**, and confirm both disappear on the next refresh.
6. Share activity again, then remove the friendship. Confirm B loses activity access even if both share a group, and that a stale Join attempt fails.
7. Publish activity from one of two sessions on A and close that session. Confirm the remaining session stays online without inheriting the closed session's label.

Run the automated activity smoke check on a fresh local stack:

```sh
cargo build --locked -p api
VERIFY_RATE_LIMITS=off .agents/skills/verify-adept/auth-smoke.sh pnpm --filter mock smoke:activity
```

`VERIFY_RATE_LIMITS=off` lets the fixture script register accounts after the auth smoke uses the signup quota, and applies only to the helper's isolated API. For architecture details, see [docs/architecture/friends.md](../architecture/friends.md) and [docs/architecture/presence.md](../architecture/presence.md).
