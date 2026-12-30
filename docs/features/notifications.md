# Notifications

## How it works

Riftnet alerts you about new DM and group messages, incoming calls, friend requests, and friends who start a game. Open **Settings -> Notifications** to pick which categories alert you (synced to your account) and how much detail popups show on this device.

| Riftnet window | What you see |
| --- | --- |
| In the background | System popup (desktop app, or browser with permission) |
| Focused on another view | In-app toast in the bottom-right corner (calls use the ringing prompt) |
| Focused on the chat that received the message | Nothing |

Popups and toasts show the sender's avatar (or initial on a colored circle), their name, and the message or event. Clicking one brings Riftnet to the front and opens the conversation (for messages and calls), **Requests** (for friend requests), or **Friends** (for game alerts).

Alerts clear automatically once they stop mattering (the chat is read on any device, the call is answered or ends, or the friend request is resolved). Signing out of the desktop app closes its open popups.

## What silences an alert

Checks run in order; the first match suppresses the alert:

1. Your presence is set to **Do not disturb**.
2. The category is off in **Notify me about** (account-wide, stored at `/me/settings/notifications`).
3. The sender or caller is blocked, or the message is your own from another device.
4. The conversation is muted (bell icon in the chat header; affects messages only, not calls).
5. The same event already triggered an alert (deduplicated for 24 hours for messages, 10 minutes for calls and friend requests, and 30 minutes for games).

Games already running when you sign in or reconnect are treated as a baseline and do not trigger alerts.

## Privacy controls (per device)

**Settings → Notifications → Privacy** controls what popups and toasts display:

- **Name and message:** Sender name plus up to 140 characters of text.
- **Name only:** Sender name without message text.
- **Nothing:** Generic text ("You have a new message") with no names, groups, game titles, or avatars.

Privacy level, **Desktop notifications**, and **Notification sound** are saved per device so a shared computer can stay stricter than your main PC.

## Platform limits

- **Riftnet must be running** on desktop and web. Closed apps, closed tabs, and signed-out sessions do not receive alerts. [Android](#android-push) works while closed.
- **Every signed-in device alerts.** Reading the chat on one device clears the alert on the others.
- **Web:** Needs HTTPS (or `localhost`) and browser notification permission.
- **Windows:** Requires an installed build whose Start menu shortcut carries `app.riftnet.desktop`. Focus Assist can suppress toasts.
- **Linux:** Requires a desktop notification daemon (`org.freedesktop.Notifications`). Click-through requires action support.
- **Development builds:** Unpackaged Electron dev builds may show "Electron" instead of "Riftnet" as the sender.
- **Sound:** Uses the OS default notification sound. In-app toasts are silent.
- **Coverage:** Community server channel messages and mentions do not send alerts yet. The bell in the top bar lists unread DMs and friend requests, but there is no history of past alerts.
- **Mute sync delay:** Mute changes made on another device can take up to one minute to take effect locally.

## Android push

The Android app gets notifications while it is closed, through Firebase Cloud Messaging (FCM). It covers **DMs, group messages and friend requests**. Calls, games and server mentions are not sent to phones yet.

```mermaid
flowchart LR
    A[Message or friend request] --> B[PushEventBus]
    B --> C[NATS: open apps]
    B --> Q[Queue] --> S[PushService] --> F[FCM] --> P[Phone]
```

- **Hook:** `PushEventBus` (`services/api/src/features/push/bus.rs`) wraps the normal event bus and queues a copy of the events that matter. Sending happens in the background, so a slow or failing FCM never delays a message. A full queue drops the notification, not the message.
- **Who gets it:** one query applies the rules in [What silences an alert](#what-silences-an-alert): Do not disturb, category, block and mute. Phones whose login was revoked or expired get nothing.
- **Phone token:** the app sends its FCM token to `PUT /me/push`. It is stored on the phone's row in `devices` and removed on logout, when notifications are turned off for the app (`DELETE /me/push`), or when FCM says the app is gone. Logging out also deletes the Android notification channels, so a phone that logged out offline shows nothing; it drops its own token the next time it is online.
- **Clearing:** when the chat is read on any device or the request is answered, the server sends a silent push that removes the notification. Redis remembers which ones were shown (7 days), so nothing is sent for chats that never alerted.
- **Tapping** opens Messages or Requests. It will open the chat once real chats are in the mobile app.
- **Limits:** a phone that was **force-stopped** in Android settings gets nothing until the app is opened again. Some phone brands limit background apps; if nothing arrives on a Xiaomi, turn on **Autostart** for Riftnet. The Xiaomi we tested did not need it, even with the app swiped away.
- **App open:** Android does not draw our pushes while the app is on screen, so the app draws them itself (`mobile/src/notifications/background.ts`).

**You → Notifications** in the app sets what a notification shows. The server applies it before sending, so with **Name only** or **Nothing** the message text never reaches Google.

### Set up FCM

The Firebase project is `riftnet-518123`, app `app.riftnet.mobile`.

1. `mobile/google-services.json` is the app's half. It is not secret and is committed. The Android build fails without it.
2. The server's half is a **service account key** (Firebase → Project settings → Service accounts). It is secret: anyone who has it can send notifications as Riftnet.
3. Put it in the server's `.env` as one line, `FCM_SERVICE_ACCOUNT=<output of base64 -w0 key.json>`, and restart the API. If it is empty, phone notifications are off and everything else works.

## Verify notifications

Use two accounts that are friends and share a DM.

1. As account A, open **Settings -> Notifications**, turn a category off, reload, and confirm it stays off.
2. Focus another app. As account B, send A a message. Confirm A gets a system popup and clicking it focuses the DM.
3. Focus A on a different chat and have B send again. Confirm A sees an in-app toast instead of a system popup.
4. Mute the DM in A, focus another app, and have B send again. Confirm no popup appears while the unread badge still updates.
5. Set A to **Do not disturb** and confirm no alerts fire until you switch back.
