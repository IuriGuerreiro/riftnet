# Profiles, avatars, and banners

## In plain terms

Every Riftnet user has a profile card showing their display name, username, pronouns, custom status, bio, accent color, avatar, and banner. When you upload an avatar or banner, the server checks the real image format, strips camera/location metadata (EXIF/GPS), crops and converts it to WebP, and pushes your update live to friends and shared chats. Unlike chat attachments, profile images never expire.

## Technical details

Backend: `services/api/src/features/users/`. Contract: `proto/v1/users.proto`.

### Profile fields

| Field | Validation |
| --- | --- |
| `display_name` | 1 to 32 chars after trim, no control chars (`""` clears) |
| `custom_status` | Up to 128 chars after trim, no control chars (`""` clears) |
| `bio` | Up to 190 chars, newlines allowed, no other control chars |
| `pronouns` | Up to 40 chars after trim, no control chars (`""` clears) |
| `accent_color` | `"#rrggbb"` (stored as integer; `""` clears) |
| `name_color` | `"#rrggbb"` color of the name in chat, member lists, and cards (`""` clears). Clients lighten it when it is too dark to read |
| `status_emoji` | One emoji, up to 16 chars, shown before the custom status (`""` clears) |
| `links` | Up to 5 `https://` URLs of 200 chars each, no credentials; normalized and deduplicated (`[]` clears) |
| `avatar_hash` | Hex ID (`BLAKE3(image + nonce)`) or null |
| `banner_hash` | Hex ID (`BLAKE3(image + nonce)`) or null |

### HTTP endpoints

All routes require Bearer authentication. Profiles and avatars are readable by any signed-in user (matching `/users/search`).

| Method and path | Behavior |
| --- | --- |
| `PATCH /me` | Atomic update of `{ display_name?, bio?, custom_status?, pronouns?, accent_color?, name_color?, status_emoji?, links? }` (missing = keep, `""` = clear) |
| `PUT /me/avatar` / `DELETE /me/avatar` | Upload (raw body, max 8 MB) or remove avatar |
| `PUT /me/banner` / `DELETE /me/banner` | Upload (raw body, max 8 MB) or remove banner |
| `GET /users/{id}` | Fetch user profile |
| `GET /users/{id}/avatar/{hash}?size=128\|512` | Returns 5-minute signed WebP URL |
| `GET /users/{id}/banner/{hash}` | Returns 5-minute signed WebP URL (`960x384`) |

Avatar and banner uploads share a rate limit of 10 uploads per hour per user.

### Server nicknames

`PUT /servers/{id}/members/me/nickname` takes `{ nickname }` (same rules as `display_name`, `""` clears, 20 per minute) and returns `204`. It is stored in `server_members.nickname`, so leaving a server removes it.

In a server, a member's name is the nickname, then the display name, then the username. The member list (`name`, `nickname`, `name_color`) and channel message `author_name` follow this order. A change pushes `ServerUpdated` to every member, and clients refetch the member list. A colored role wins over `name_color` in the member list.

### Image pipeline (`services/api/src/features/users/image.rs`)

1. Inspects magic bytes to allow only PNG, JPEG, WebP, and GIF (first frame); rejects SVG, HEIC, and other types.
2. Enforces decode bounds (4096 px per side, ~80 MB decode memory) and a concurrency cap of 2 simultaneous decodes (`429` before reading the body when busy).
3. Center-crops and re-encodes as lossless WebP (avatars: `128x128` and `512x512`; banners: `960x384`), stripping all EXIF and GPS metadata.
4. Stores files under `avatars/{user_id}/{hash}/{width}.webp` and `banners/{user_id}/{hash}/{width}.webp` in the S3 bucket. Because attachment cleanup only reads the attachments table, profile images never expire.
5. Replaces the hash atomically in Postgres and deletes the previous hash's files (best effort). Because every upload gets a new hash, clients can cache images indefinitely by hash.

### Live updates and client UI

- Any profile change pushes `UserUpdated` to the user, accepted friends, and shared conversation members.
- Clicking a name or avatar opens a floating profile card (`client/src/features/profile/`, mounted via `ProfileCardHost` in `routes/home.tsx`). **Edit profile** renders the same card as a live preview.
- Presence and notification preferences are documented in [user-settings.md](user-settings.md).
