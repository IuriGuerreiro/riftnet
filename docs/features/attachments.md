# Attachments

## How it works

You can attach files to messages in DMs, group DMs, and server text channels using the **Attach files** button next to the message box. Files upload in 8 MiB chunks to S3-compatible object storage (MinIO in local dev and production) and attach to the message when you send it.

What is supported today:

- **Up to 100 MiB per file** by default (configurable on the API via `ATTACHMENT_MAX_BYTES`), and up to **10 attachments per message**.
- **Up to 1 GB of unexpired files per user.** Space frees up when files expire or you delete their messages.
- **Inline previews** for images and videos, plus direct download links signed by the API.
- **Download warnings** show the filename and size before downloading. Recognized images and videos skip the warning when the file type and extension agree. SVG files and unknown formats require confirmation.
- **Automatic expiry:** Attachments expire after **7 days** by default (`ATTACHMENT_TTL_HOURS = 168`) and are removed by an hourly cleanup job.

![Riftnet shows the archive name and size before downloading](images/safety/file-download.png)

Current limits:

- Unlimited file sizes, permanent retention, and direct peer-to-peer file transfers are planned for later, not shipped yet. See [docs/architecture/files.md](../architecture/files.md).

## Verify an image from history

Use two accounts with an existing DM and an API connected to local MinIO object storage.

1. Open a DM between the two accounts, attach a small PNG, and send the message.
2. In the recipient's session, confirm the message renders an image preview and that opening or downloading it matches the original file.
3. Reload the recipient's session, reopen the DM, and confirm the preview and download still work from history.

Use a fresh upload for testing because older attachments expire automatically.
