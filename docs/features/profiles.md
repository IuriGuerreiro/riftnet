# Profiles

## How it works

Open your account menu at the bottom left and choose **Edit profile**. Your profile is visible to other signed-in users via floating profile cards when they click your name or avatar in chat, member lists, or DM headers. Changes sync live to your friends and shared conversations.

Open **Settings → Profile** to edit your details, avatar, and banner. The live preview shows your draft. Choose **Save profile** to apply all edits, including image removals, or **Discard** to undo unsaved changes. If an upload fails, successful edits stay saved. Retry to finish the remaining changes.

Your availability changes immediately from the **Status** menu in **Profile**. Custom status text saves with your profile.

What you can customize today:

- **Display name:** 1 to 32 characters.
- **Bio:** Up to 190 characters (newlines allowed).
- **Pronouns:** Up to 40 characters.
- **Custom status:** Up to 128 characters, shown on your profile card and beside your DMs, and updated live.
- **Avatar and banner:** Upload PNG, JPEG, WebP, or GIF (first frame) up to 8 MB each. The server strips EXIF/GPS metadata and saves lossless WebP images (avatars at 128 px and 512 px; banners at 960x384). You crop the avatar yourself before uploading; banners are cropped to the center. Unlike chat attachments, avatars and banners do not expire.
- **Accent color:** Hex `#rrggbb` tint for your profile card.
- **Name color:** Hex `#rrggbb` color for your name in chat, member lists, and your card. Very dark colors are lightened so they stay readable.
- **Status emoji:** One emoji shown before your custom status.
- **Links:** Up to 5 `https://` links on your card.
- **Server nickname:** Open a server's menu and choose **Change nickname**. Only that server shows it. Leave it empty to use your display name.
- **Presence selector:** In **Settings → Profile**, under **Status**, choose **Online**, **Idle**, **Do not disturb**, or **Invisible**. Saved to your account across devices. **Invisible** appears offline to everyone else; **Online** enables automatic idle detection after 5 minutes of inactivity, or when Riftnet is hidden.

For API endpoints and image-processing rules, see [docs/architecture/profiles.md](../architecture/profiles.md) and [docs/architecture/user-settings.md](../architecture/user-settings.md).

## Verify an update from another account

Use two accounts with an existing DM and a small test image.

1. Open a DM between both accounts.
2. Change account A's display name, custom status, and accent color. Choose an avatar, zoom and drag to adjust the crop, and choose **Apply crop**. Choose a banner.
3. Check the preview and confirm account B still sees the old profile. Choose **Save profile** once.
4. In account B's session, confirm the DM and profile card show the new display name and avatar live. Reload session B and confirm both persist.
