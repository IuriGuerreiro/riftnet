# File sharing and attachments

## In plain terms

When you attach a file to a DM or group DM today, your app splits it into 8 MiB chunks, uploads them to our S3-compatible object storage (MinIO in dev and production), and links the completed file to your message. Images and videos show inline previews, and files expire automatically after 7 days.

Longer term, we plan to add direct peer-to-peer transfers so large files (like game VODs and replays) can move straight between users without hitting server storage caps. Peer-to-peer file transfer is not shipped yet.

## Shipped attachment pipeline (today)

Code: `services/api/src/features/attachments/`. Storage: S3-compatible bucket via `aws-sdk-s3` (`S3FileStore`).

### Limits and retention

- **Default max file size:** 100 MiB (`ATTACHMENT_MAX_BYTES = 104857600`).
- **Storage per user:** 1 GiB of unexpired files (`ATTACHMENT_USER_MAX_BYTES`). Deleting a message frees its files right away.
- **Storage for all chat files:** 40 GiB (`ATTACHMENT_TOTAL_MAX_BYTES`). Expired files count until the hourly cleanup removes them.
- **Free disk space:** production refuses uploads that would leave less than 15 GiB free (`ATTACHMENT_MIN_FREE_BYTES`, 0 in development). This also stops uploads that are already running.
- **When storage is full:** the API answers 409 with `user_storage_full` or `storage_full`. An upload counts from the moment it starts, and an unfinished one counts for up to 24 hours.
- **Chunk size:** 8 MiB (`CHUNK_SIZE`), each chunk verified with a BLAKE3 hash header.
- **Attachments per message:** Up to 10.
- **Retention:** 7 days by default (`ATTACHMENT_TTL_HOURS = 168`). A background cleanup task runs every hour to remove expired attachments from Postgres and object storage.
- **Scope:** DMs and group DMs only (not community server channels). Profile avatars and banners use the same bucket under separate prefixes and never expire (see [profiles.md](profiles.md)).

### HTTP flow

1. `POST /attachments`: Checks conversation membership, blocks, and size limits, then creates a pending upload record.
2. `PUT /attachments/{id}/chunks/{idx}`: Uploads each 8 MiB chunk with its BLAKE3 hash.
3. `POST /attachments/{id}/complete`: Finalizes the upload so the attachment ID can be referenced in a `SendMessage` frame.
4. `GET /attachments/{id}`: Returns a short-lived presigned download URL after verifying conversation access.
5. `GET /attachments/{id}/preview`: Returns a presigned inline preview URL (valid up to 1 hour) for supported image and video types.

## Future design: peer-to-peer + relay (not shipped)

Planned after core voice and screen sharing mature:

- Split files into BLAKE3-hashed chunks for integrity checking and deduplication.
- Try direct **P2P transfer** first; fall back to a temporary **relay cache** (MinIO / Cloudflare R2, 1 to 7 days up to a relay cap) when the recipient is offline.
- Files larger than the relay cap transfer P2P-only while both sides are online.
- Self-hosted community nodes can act as permanent seeders; paid tiers could offer permanent retention on hosted storage.

Open questions for the future design:

- Final chunk size and resume protocol for multi-gigabyte P2P transfers.
- Abuse and malware/illegal-content controls on relay-cached files.
- UX when a relay copy expires and no seeder is online.
