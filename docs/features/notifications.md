# Notifications

Riftnet alerts you about new messages, incoming calls, friend requests, and friends who start a game. Open **Settings → Notifications** to choose what alerts you and what popups show.

## How alerts are delivered

| Riftnet window | What you get |
| --- | --- |
| In the background | A system popup (desktop app, or a browser with permission) |
| Focused | An in-app toast in the bottom-right corner; calls use the existing ringing prompt |
| Focused, on the chat that got the message | Nothing |

Popups and toasts show the person's profile picture, their name on top, and the message or event below. People without a picture get their initial on a coloured circle.

Clicking a popup or toast brings Riftnet to the front and opens the source:

- Messages and calls open the conversation.
- Friend requests open **Requests**.
- Game alerts open **Friends**.

Alerts clear themselves when they stop mattering. Signing out of the desktop app closes its outstanding popups. Examples: the chat is read on any device, the call is answered or ends, or the friend request is accepted or removed.

## What can silence an alert

Checks run in this order. The first match drops the alert.

1. **Do not disturb** status silences everything.
2. The category is off in **Notify me about**. These four switches are saved to your account (`/me/settings/notifications`).
3. The author or caller is blocked, or the message is your own from another device.
4. The chat is muted. Use the bell in the chat header. Mutes are saved per account and affect messages only, not calls.
5. The same event was already shown. Each message, call, friend request, or game alerts at most once. Repeats are dropped for 24 hours, 10 minutes, 10 minutes, and 30 minutes respectively.

The first friend activity list after you sign in or reconnect is a baseline. Games that were already running are not announced.

## Privacy

**On this device → Privacy** controls what popups and toasts may show:

- **Name and message**: sender and up to 140 characters of text.
- **Name only**: sender, but not the text.
- **Nothing**: "You have a new message" with no names, groups, game titles, or avatars.

Encrypted messages never show their content. This choice, **Desktop notifications**, and **Notification sound** are stored on this device only. A shared or lock-screen device can be stricter than your others.

## Try it

Use two test accounts that are friends and share a DM.

1. As account A, open **Settings → Notifications**. Turn a category off, reload the page, and confirm it stays off.
2. Focus another app. As account B, send A a message. A gets a system popup. Click it: Riftnet comes forward on the DM.
3. Keep A focused on another chat. B sends again. A sees an in-app toast and no system popup.
4. In A, open the DM and choose **Mute notifications**. Focus another app. B sends again. A gets no popup, but the unread badge still updates.
5. Set A to **Do not disturb**. Nothing alerts until you change it back.

## Platform limits

- **Riftnet must be running.** There is no push service yet. Closed apps, closed browser tabs, and signed-out sessions get nothing. On macOS, closing the last window stops alerts until it is reopened.
- **Every signed-in device alerts.** The server does not pick one active device. Reading the chat on one device clears the alert on the others.
- **Web** needs HTTPS (or localhost) and browser permission. Choose **Allow** in settings. If you blocked notifications, re-enable them in the browser's site settings. Browsers collapse alerts with the same tag across tabs, so two tabs do not double up. They may still stay quiet while the tab is focused or the OS is in focus mode.
- **Windows** shows toasts only for an installed app whose Start menu shortcut has the app's AppUserModelID (`app.riftnet.desktop`). The installer sets this up. Focus Assist can hide toasts.
- **macOS** asks for permission the first time an alert is shown. Focus modes can hold alerts.
- **Linux** needs a desktop notification service (`org.freedesktop.Notifications`). Most desktops include one. Window managers without one show nothing. Click-through needs a service that supports actions.
- **App name:** unpackaged development builds may show "Electron" as the sender. Packaged builds show Riftnet.
- **Profile pictures** load with a short time limit. If the picture is slow or fails, the popup uses the initial instead. Some systems crop or hide popup images. macOS always shows the app icon and may show the picture only as a small side image. Linux shows it only if the notification service supports images.
- **Sound** uses the system's default sound. There is no custom sound, and toasts are silent.
- **Coverage:** server channel messages, mentions, and a notification history are not included yet.
- **Muted chat cache:** mute changes made on another device can take up to a minute to apply here.
