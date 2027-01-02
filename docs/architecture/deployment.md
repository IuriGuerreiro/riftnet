# Deployment (prod)

## In plain terms

Production runs on one VPS plus Cloudflare:

- **App stack:** The web app, API, databases (Postgres, ScyllaDB, Redis), NATS, and MinIO run inside Docker. It opens no public ports; traffic enters through a Cloudflare Tunnel.
- **Media server:** The Rust voice/screen-share server (`services/media`) runs on the same VPS with one public UDP port. It is a separate Compose project, so it can move to its own machine later.
- **Marketing site (`riftnet.app`):** Static site deployed automatically on Cloudflare Workers.
- **Desktop installers:** Built by GitHub Actions for Windows (NSIS) and Linux (AppImage), signed with an Ed25519 key for auto-updates.

## Machine layout

One VPS (2 cores, 4 GB RAM, 4 GB swap), shared with a few unrelated apps:

| Compose project | Runs |
|---|---|
| `discord2-prod` | web, api, postgres, scylla, redis, nats, minio, cloudflared |
| `discord2-media` | media (voice/video SFU) |

Each service in `discord2-prod` has a `mem_limit`, so Riftnet cannot starve the other apps. Scylla also needs `--reserve-memory`: by default it keeps 1.5 GB free for the system and refuses to start under the limit.

The Compose projects keep the old `discord2-*` names. Renaming them would start
a second, empty stack.

- The app stack opens **no public ports**. Cloudflare Tunnel is the only way in.
- Media opens **one public UDP port** for voice/video, because Cloudflare
  Tunnel can't carry UDP.
- Media reaches NATS on the VPS's own **Tailscale** IP (private VPN), the only
  place NATS is published.

```mermaid
flowchart LR
    U[Browser / desktop app] -- HTTPS + WSS --> CF[Cloudflare]
    CF -- tunnel --> CFD[cloudflared]
    subgraph VPS
      CFD --> WEB[web] & API[api] & MINIO[minio]
      MEDIA[media SFU]
      API --> PG[(postgres)] & SC[(scylla)] & RD[(redis)] & NATS[nats]
    end
    MEDIA -- Tailscale --> NATS
    U -- UDP --> MEDIA
```

| Public hostname | Tunnel service |
|---|---|
| `app.<domain>` | `http://web:80` |
| `api.<domain>` | `http://api:7100` (HTTP + WebSocket) |
| `files.<domain>` | `http://minio:9000` (file downloads) |

Write the service literally as `web:80`. cloudflared runs inside the same
Docker network, so Docker service names resolve.

## Secrets

- `infra/prod/.env` (server) and `infra/prod/media/.env` (VPS).
  Templates: the `.env.example` next to each.
- Git-ignored. Never commit. `chmod 600`.
- Generate passwords with `openssl rand -hex 24`.
- `NATS_PASSWORD` must be **the same** in both files.
- The api's signing key is made automatically on first boot
  (`secrets-init`) and lives in the `secrets` volume.
  Losing that volume logs everyone out.

## 1. Cloudflare (once)

1. Add the domain to Cloudflare and switch nameservers at the registrar.
2. Zero Trust → Networks → Tunnels → Create (cloudflared). Copy the token
   into `TUNNEL_TOKEN` in the server `.env`.
3. Add the 3 public hostnames above (type HTTP).
4. No Cloudflare Access policy: it would block the desktop app.

## 2. Tailscale (once)

Install on both machines:
```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh --advertise-tags=tag:servers   # server
sudo tailscale up --ssh --advertise-tags=tag:vps       # VPS
tailscale ip -4                                         # note it
```

Policy (admin console → Access controls), the parts that matter:
- `acls`: you → everything; `tag:vps` → `tag:servers:4222` (NATS only);
  `tag:servers` → `tag:vps:22`.
- `ssh`: you → both as root; `tag:servers` → `tag:vps` as root.
- No other users get access. Keep the `tests` block: it refuses a save that
  would open NATS wider or let others SSH in.

SSH is Tailscale SSH (no keys): from the server, `ssh root@<vps tailscale ip>`.
Password SSH on the VPS is disabled.

## 3. Server

Needs Docker + Compose.
```sh
cp infra/prod/.env.example infra/prod/.env       # fill in, TAILSCALE_IP = server's
docker compose -f infra/prod/compose.yml --env-file infra/prod/.env up -d --build
docker compose -f infra/prod/compose.yml --env-file infra/prod/.env ps
```
First boot takes a minute or two: Scylla starts, then the api migrates and starts.

Nightly backups: cron `infra/prod/backup.sh`. It saves accounts, messages, pictures and the signing key into `infra/prod/backups`, and keeps 14 days. Files sent in chats are not saved, because they expire after 7 days anyway. Copy that folder to another machine, or a lost VPS takes the backups with it.

Phone notifications need `FCM_SERVICE_ACCOUNT` in `.env`. See [Set up FCM](../features/notifications.md#set-up-fcm).

## 4. VPS (media)

Needs Docker + Compose, and the public IP on its own network interface
(`ip a` shows it). No GitHub on the VPS. Ship code from the server:

**On the server** (building on the VPS is very slow, so build here):
```sh
docker compose -f infra/prod/media/compose.yml --env-file infra/prod/media/.env build
docker save discord2-media-media:latest | gzip > ~/adept-media-image.tar.gz
tar czf ~/adept-media.tar.gz infra/prod/media     # first time: compose + .env
scp ~/adept-media.tar.gz ~/adept-media-image.tar.gz root@<vps>:/opt/
```

**On the VPS**:
```sh
mkdir -p /opt/discord2 && cd /opt/discord2
tar xzf ../adept-media.tar.gz                     # first time / config change
gunzip -c ../adept-media-image.tar.gz | docker load
docker compose -f infra/prod/media/compose.yml --env-file infra/prod/media/.env up -d --force-recreate
docker compose -f infra/prod/media/compose.yml logs --tail 20
```
Healthy log: `media UDP listening`, then `media ready`.

Media `.env`: `MEDIA_IP` = VPS public IP, `MEDIA_PORT` = the UDP port,
`MAIN_TAILSCALE_IP` = server's Tailscale IP, `NATS_PASSWORD` = same as server.

## 5. Release the desktop app

The desktop app is Electron (`client/electron`) with a Rust Node addon (`client/native`). The **Release app** workflow builds a Windows x64 installer (NSIS) and a Linux x64 AppImage, and publishes them to this repository's GitHub Releases. Installed apps check GitHub Releases with `electron-updater` and ask the user before they install a new version. Installed apps download anonymously, so the repository must be public before you publish.

`tools/release/electron.mjs pack` does the packaging for both workflows. It bakes the update channel into the app (`package.json` → `riftnetUpdates`) and writes the feed file next to the installer.

### Set up

Set the Actions variables `PROD_API_HTTP` and `PROD_API_WS`. Set the `desktop-release` environment's deployment branches to the refs allowed to publish. Both workflows sign every installer with an Ed25519 key, and installed apps refuse an update whose signature doesn't match `UPDATE_KEY` in `client/electron/updater.mjs`.

Store the private key (PEM) as the secret `RIFTNET_UPDATE_SIGNING_KEY` in two environments: `desktop-release` (deployment branch `prod` only) and `desktop-nightly` (deployment branch `main` only). Do not store it as a repository secret: a workflow on any branch could read it.

The installer has no Windows code signing yet, so SmartScreen warns on install.

### Build and publish

1. Bump `version` in `client/package.json` for each release. Promote the commit to `prod`.
2. Run **Release app** from `prod`. The workflow refuses any other branch. Select `create_draft` and enter the release notes to show in the app. Leave `create_draft` clear to only build workflow artifacts.
3. Check the draft has `riftnet-windows-x64-setup.exe` (+ `.blockmap`), `riftnet-linux-x86_64.AppImage`, a `.sig` file for both desktop files (updates fail without it), `latest.yml` and `latest-linux.yml`. Publish it as the latest stable release.
4. Installed apps find later releases with **Check for updates**.

Two older builds can't update themselves: v0.0.2 and earlier (the Tauri app), and nightlies from before 15 December 2026 (signed with the old update key). Those users must download and run the new installer once. Say so in the first release notes.

On Linux, the AppImage needs FUSE 2. Ubuntu 22.04+ users install it with `sudo apt install libfuse2t64` (or `libfuse2` on older releases).

### Android APK

The Android app still shows sample messages, servers and calls, so **Release app** leaves it out by default. Select `include_android` to build it, sign it and add `riftnet-android-arm64.apk` to the draft. The version comes from `client/package.json`, and `mobile/app.config.js` turns it into Android's `versionCode`, so the same version bump covers both apps. It supports 64-bit ARM phones only. There is no in-app updater: users install each new APK by hand.

- **Signing:** the `desktop-release` environment holds `ANDROID_KEYSTORE` (base64 PKCS12, key alias `riftnet`) and `ANDROID_KEYSTORE_PASSWORD`. Keep an offline backup of both. Without them, installed apps can never be updated.
- **Pushes to `prod`:** the **Android** workflow builds the app when mobile code changes and attaches `android-test-apk`. That build uses the public debug key, so uninstall it before installing a release.

### Nightly builds

The **Nightly** workflow builds the same Windows and Linux packages from `main` and publishes them as a GitHub pre-release. Stable releases are unchanged.

- **When:** only when you start it with **Actions → Nightly → Run workflow** on `main`. There is no schedule.
- **Version:** the next patch plus `-nightly.<UTC date>.<run number>`, for example `0.0.3-nightly.20261206.12`. Each nightly gets its own tag and is never marked as the latest release.
- **Assets:** `riftnet-nightly-windows-x64-setup.exe`, `riftnet-nightly-linux-x86_64.AppImage`, their `.sig` files, and blockmaps.
- **Updates:** nightly installs read `nightly.yml` / `nightly-linux.yml` from the `update-feed` pre-release, which each nightly overwrites. Their download URLs point at the nightly's own tag. Stable installs read `releases/latest`, which never points at a pre-release, so they never receive a nightly. Do not delete the `update-feed` release.
- **Switching channel:** **Settings → About → Updates** has a Stable / Nightly choice, saved on the device. A build starts on the channel it was built for. Switching from Nightly to Stable can install an older version on purpose. The next stable release then updates normally.

### Moving from the Tauri build

The Windows installer looks for the old Tauri build's uninstall entry (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Riftnet`) and runs its uninstaller silently, so users end up with one Riftnet. Tauri installs don't auto-update to Electron: users install the new build once. Keep the `tauri://` CORS origins until those installs are gone.

### Build an MSIX for Microsoft Store

The **Build MSIX** workflow produces a Windows x64 package as the `riftnet-windows-x64-msix` Actions artifact. It runs when its workflow or packaging script changes and can also be started manually after it reaches the default branch. It does not publish to the Store.

1. Reserve Riftnet in [Partner Center](https://partner.microsoft.com/dashboard) and open **Product management → Product identity**.
2. Set the repository Actions variables `STORE_IDENTITY_NAME`, `STORE_PUBLISHER`, and `STORE_PUBLISHER_DISPLAY_NAME` to the exact `Package/Identity/Name`, `Package/Identity/Publisher`, and `Package/Properties/PublisherDisplayName` values. Without all three values, the workflow builds with a temporary development identity. A partially configured identity fails the build.
3. Run **Build MSIX**. The package adds one to the app's major version and appends `.0`, so app `0.0.2` becomes package `1.0.2.0`. This preserves version order and meets the Store's requirement for a nonzero major version. Increase the app version before submitting subsequent Store updates.
4. Download the artifact. Check `BUILD.txt`, the extracted `AppxManifest.xml`, and the `.sha256` checksum. A temporary identity must be replaced by rebuilding before submission.
5. Upload the unsigned `.msix` to the Store submission. Microsoft signs MSIX packages after certification. This unsigned artifact is not a standalone installer.

The MSIX targets Windows 11. It packages the unpacked Electron app and has no update feed, so Riftnet's GitHub updater stays off. Store installations receive Store updates.

On Windows with the Windows SDK installed, reproduce the build from the repository root:

```powershell
$env:VITE_API_HTTP = 'https://api.riftnet.app'
$env:VITE_API_WS = 'wss://api.riftnet.app/ws'
$env:VITE_DESKTOP_UPDATES = '0'
pnpm install --frozen-lockfile
pnpm --filter client build
node client/native/build.mjs --release
node client/electron/build.mjs
pnpm --filter client exec electron-builder --win dir --publish never
./tools/release/msix.ps1
```

MakeAppx validates the manifest and package. The script unpacks the result and compares the executable with the original build. Before publishing, test installation, launch, login, microphone, camera, screen sharing, and a Store update on Windows. The `runFullTrust` capability needs an explanation during Store submission because Riftnet runs as a desktop application.

## 6. Landing site (riftnet.app)

`site/` is the landing page plus the docs at `/docs/`, served as static files on Cloudflare Workers. Cloudflare's Git integration (Workers Builds) builds and deploys it; there is no GitHub Action. `site/wrangler.jsonc` attaches it to `riftnet.app` and `www.riftnet.app` as custom domains, so neither hostname may have an existing DNS record.

### Set up (once)

In Cloudflare: **Workers & Pages → Create → Import a repository**, pick `IuriGuerreiro/riftnet`, then set:

| Setting | Value |
| --- | --- |
| Project name | `riftnet-site` (must match `name` in `wrangler.jsonc`) |
| Production branch | `prod` |
| Root directory | leave empty (repository root) |
| Build command | `pnpm install --frozen-lockfile --filter site && pnpm --filter site build` |
| Deploy command | `pnpm --filter site exec wrangler deploy` |
| Build watch paths | include `site/*`, `docs/*` and `pnpm-lock.yaml` |

Run everything from the repository root with `--filter site`. Running `pnpm build` at the root builds every package, and `wrangler deploy` refuses to run in a workspace root.

Turn off non-production branch builds, or keep them for preview URLs.

### Deploy

Merge `main` into `prod`. Cloudflare builds and deploys when `site/` or `docs/` changes. To deploy from a laptop: `pnpm --filter site deploy` after `wrangler login`.

### Docs

[VitePress](https://vitepress.dev) turns the Markdown files in `docs/` into pages at `riftnet.app/docs/`.

- A new file in `docs/features/` or `docs/architecture/` shows up in the sidebar by itself. Its `# Title` is the menu name.
- Links to other docs, images and Mermaid diagrams work the same as on GitHub. Links to code and unpublished pages go to GitHub.
- `site/.vitepress/published.ts` lists what stays off the site: `product/`, `brand/`, `decisions.md` and this page.

### Design preview (retired)

The `design/` mock app was removed after its screens moved into `client/`. Its Cloudflare Worker, `adept-design`, was deployed by hand and may still exist. Check whether anyone still uses its preview, then delete it in the Cloudflare dashboard or with `wrangler delete --name adept-design`.

## Update / redeploy

- **API, web and media**: merge `main` into `prod`. The **Deploy** workflow does the rest.
  Web needs a one-time setup on the main box (see below).
  The web build reads the `PROD_API_HTTP` and `PROD_API_WS` repository variables.
- **Desktop app**: see section 5.
- **Landing site**: merge `main` into `prod`. Cloudflare Workers Builds does the rest.
- Changing the domain: update `PROD_API_HTTP` and `PROD_API_WS`, then redeploy web and rebuild the desktop app (URLs baked in).

Always pass `--no-deps <service>`. A plain `up -d --build` would replace the
deployed API with a local build.

### What a deploy does

1. Run CI, then build both images and push them to private GHCR
   (GitHub's image registry).
2. Skip if `prod` already has a newer commit. Only one deploy runs at a time.
3. Join Tailscale with a short-lived OIDC login. No key is stored.
4. **API**: dump Postgres to `/var/backups/adept` (newest 14 kept), replace only
   `api`, check the container, then the public `/health`.
5. **Media**: only if the API deploy passed and the media fingerprint differs from
   the running container's. The fingerprint (`scripts/media-fingerprint.sh`) covers
   media code, its shared libs, protos and crates. A restart drops live calls.
   The check is `/ready`, which does a real NATS round trip.
6. If a check fails, put the old image back and fail the run.

**Migrations are not undone.** The old API starts on the newer database, so every
migration must work with the previous API version. Add columns first, remove them in
a later release. API images built before this pipeline refuse to start after a newer
migration, so ship no migration in the first automated deploy.

A changed Compose file or `.env` is not deployed by CI. Run the setup script again, then
`sudo /opt/adept-deploy-api/deploy.sh apply`. The workflow warns when the installed files are old.

### Set up automatic deploys (once)

1. **App stack**. Use a checkout of this version and the live `.env`:

   ```sh
   sudo infra/prod/setup-deploy.sh api /path/to/live/infra/prod/.env
   sudo infra/prod/setup-deploy.sh web /path/to/live/infra/prod/.env
   ```

   Each service gets its own folder: `/opt/adept-deploy-api`, `/opt/adept-deploy-web`, and `/opt/adept-deploy` for media.

   The script also sets `ip_nonlocal_bind`, so NATS can start before Tailscale
   after a reboot. `.env` is used where it is. Keep that folder.

2. **Media**. From a checkout, then on the VPS:

   ```sh
   tar c infra/prod/setup-deploy.sh infra/prod/deploy.sh infra/prod/media/compose.yml infra/prod/media/compose.deploy.yml |
     ssh root@<vps> 'mkdir -p /root/adept-setup && tar x -C /root/adept-setup'
   ssh root@<vps> /root/adept-setup/infra/prod/setup-deploy.sh media /opt/discord2/infra/prod/media/.env
   ```

   Each script creates the `adept-deploy` user. It may only run that
   service's `deploy.sh` with sudo, without arguments.

3. **Tailscale policy**. Merge these in, keep the existing rules and `tests`:

   ```jsonc
   "tagOwners": { "tag:ci-deploy": ["autogroup:admin"] },
   "acls": [
     { "action": "accept", "src": ["tag:ci-deploy"], "dst": ["tag:servers:22", "tag:vps:22"] },
   ],
   "ssh": [
     { "action": "accept", "src": ["tag:ci-deploy"], "dst": ["tag:servers", "tag:vps"], "users": ["adept-deploy"] },
   ],
   ```

4. **Tailscale → Settings → Trust credentials → OpenID Connect → GitHub**:
   - Scope **Auth Keys: Write**, tag `tag:ci-deploy`.
   - Subject: `repo:IuriGuerreiro@128285759/riftnet@1456372594:ref:refs/heads/prod`
   - Claim `workflow_ref`: `IuriGuerreiro/riftnet/.github/workflows/deploy.yml@refs/heads/prod`

5. **GitHub repository variables**:

   | Variable | Value |
   |---|---|
   | `PROD_TAILSCALE_CLIENT_ID` | from the credential |
   | `PROD_TAILSCALE_AUDIENCE` | from the credential |
   | `PROD_API_DEPLOY_HOST` | VPS's Tailscale name |
   | `PROD_MEDIA_DEPLOY_HOST` | VPS's Tailscale name or IP |

### Roll back by hand

On the machine. The next push to `prod` deploys the new version again.

```sh
cd /opt/adept-deploy-api        # or adept-deploy-web, or adept-deploy for media
sudo ./deploy.sh rollback
sudo cat last-deploy.log        # what the last run did
```

## Dev server

A second copy of the stack for testing. It runs on the VPS next to production, with its own data and passwords. Every container has a low memory cap and low priority, so production comes first.

| Address | What |
|---|---|
| `dev-app.<domain>` | web app |
| `dev-api.<domain>` | API |
| `dev-files.<domain>` | file downloads |

Calls use UDP port 17110 on the VPS's public address.

It sends no real emails. To read them, run `ssh -N -L 17225:127.0.0.1:17225 root@<VPS>` and open `http://localhost:17225`.

### How it deploys

1. A push to `main` passes **CI**.
2. The **Dev server** workflow builds the images and publishes them as `riftnet-dev-api`, `-media` and `-web`.
3. `riftnet-dev-update.timer` on the VPS looks for new images every minute and starts them. If they aren't healthy, it goes back to the last good version. Database changes are not undone.
4. The workflow waits until `dev-app.<domain>/revision.txt` shows the new commit, so a green run means it is live.

The VPS fetches the images itself, so GitHub has no access to the dev server. The packages must stay public.

To test a branch before it merges, run **Actions → Dev server** on it. An older branch may not start on a newer database.

### Desktop and phone apps

- Desktop: **Dev app** builds **Riftnet Dev** when client code on `main` changes, or by hand. The newest installers are always on the [`dev-app` pre-release](https://github.com/IuriGuerreiro/riftnet/releases/tag/dev-app). It installs next to the normal app, keeps its own login, and doesn't update itself.
- Phone: build with `EXPO_PUBLIC_API_HTTP=https://dev-api.<domain>`.

### On the VPS

Everything is in `/opt/riftnet-dev`. Run as root:

```sh
/opt/riftnet-dev/update.sh compose ps
/opt/riftnet-dev/update.sh compose logs -f api
/opt/riftnet-dev/update.sh compose down -v   # delete all dev data
journalctl -u riftnet-dev-update             # what each deploy did
```

After `down -v`, delete `/opt/riftnet-dev/good` and the timer starts it again, empty.

Changes to `infra/dev` or `infra/prod/compose.yml` don't deploy on their own. Copy `infra` to the VPS and run `infra/dev/install.sh`. The first time, also create `.env` from `infra/dev/.env.example` and put the tunnel's `config.yml` and key in `/opt/riftnet-dev/cloudflared`.

## Troubleshooting

| Symptom | Cause |
|---|---|
| NATS runs but port 4222 is closed after a reboot | Docker dropped its network: `docker network connect discord2-prod_nats discord2-prod-nats-1` |
| Deploy: `Expected one ... container` | Wrong machine or project, or a hard-killed deploy left an extra `Created` container: remove only that one |
| NATS logs `authentication error` every minute | VPS runs an old media image, or `NATS_PASSWORD` differs |
| Media `Connection refused` to NATS | Tailscale down, or policy missing `tag:vps → tag:servers:4222` |
| `ssh: tailnet policy does not permit you` | `ssh` section of the Tailscale policy is missing the rule |
| api `signing key not found` | `secrets-init` didn't run; check its logs |
