# Frontend

## In plain terms

Both the Riftnet web app and the Electron desktop app are built from one React + TypeScript codebase in `client/`. On the web, it uses standard browser APIs. On desktop, a small Electron bridge adds the custom screen picker, global push-to-talk, Share Play remote control, native notifications, and signed app updates. The Android app is a separate React Native workspace in [`mobile/`](../../mobile/README.md). It has the app shell and email login so far; the rest shows sample data. Both apps share the session store, token refresh, API types and login rules in `libs/client-shared/`.

## Stack

| Library | Role |
| --- | --- |
| React 19 + TypeScript | UI |
| Vite | Dev server and production bundle |
| Tailwind CSS v4 | Styling (no separate component CSS files) |
| TanStack Router | Type-safe routing |
| TanStack Query | API data fetching, caching, and invalidation |
| Zustand | App-wide client state (auth, active calls, live updates) |
| React Hook Form + Zod | Forms and client-side validation |
| `fetch` wrapper (`src/api/http.ts`) | HTTP calls with automatic token refresh (no Axios) |
| `@bufbuild/protobuf` | Binary WebSocket frames generated from `proto/` |
| Electron + Rust N-API addon | Desktop shell, native Share Play input, global push-to-talk |

## Data flow

```mermaid
flowchart TD
    UI["Page / component"] -->|server data| Q["TanStack Query hooks (src/api/*.ts)"]
    UI -->|app state| S["Zustand stores (src/stores/*.ts)"]
    UI -->|forms| F["React Hook Form + Zod (src/schemas/*.ts)"]
    Q --> H["http.ts / WebSocket client"]
    H --> API["services/api (HTTP + Protobuf WS)"]
    UI --> P["Platform adapters (src/platform/*)\ndesktop: window.riftnet | web: browser APIs"]
```

## Team rules

1. Fetch server data through TanStack Query hooks in `src/api/`. Do not call `fetch` directly inside components.
2. Keep app-wide state in Zustand stores (`src/stores/`) and local UI state in `useState`.
3. Validate every form with a Zod schema in `src/schemas/`.
4. Keep route pages in `src/routes/` and wire them in `src/router.tsx`.
5. Style with Tailwind utility classes (no extra CSS files outside `index.css`).

## Folder layout

```text
client/
├── src/
│   ├── routes/        pages (TanStack Router)
│   ├── components/    reusable UI and brand pieces
│   ├── features/      feature-specific UI and hooks (chat, servers, safety, notifications, etc.)
│   ├── call/          WebRTC call controls, audio pipeline, DeepFilterNet WASM, clips, zoom, laser, Share Play
│   ├── lib/           shared utilities
│   ├── api/           HTTP wrapper, WebSocket client, Query hooks
│   ├── stores/        Zustand stores
│   ├── schemas/       Zod validation schemas
│   ├── platform/      desktop vs web adapters
│   └── gen/           generated Protobuf types (do not edit by hand)
├── electron/          Electron main process, preload bridge, updater, screen picker, notifications
├── native/            Rust N-API addon (Share Play input + global push-to-talk)
└── denoise/           Rust -> WASM build for DeepFilterNet 3
```

## Auth states in the UI

```mermaid
stateDiagram-v2
    [*] --> Restoring
    Restoring --> LoggedOut: no session
    Restoring --> LoggedIn: session restored
    LoggedOut --> LoggedIn: login or register
    LoggedIn --> NeedsUsername: user.username is empty
    NeedsUsername --> Ready: username saved
    LoggedIn --> Ready: username already set
    Ready --> LoggedOut: logout or session rejected
```

The router redirects based on auth state: `/login`, `/username`, or `/`.

- `src/api/http.ts` attaches the Bearer access token and refreshes automatically before expiry (and retries once on HTTP 401).
- A refresh rejection (HTTP 401) clears the matching session and redirects to `/login`. Network errors leave the session in memory.
- Web and desktop remove the legacy `auth` entry from local and session storage at startup when permitted. They never import it. Shared HTTP refresh reads the live store, including after a desktop write failure.
- Web keeps the access token in memory and relies on a persistent HttpOnly refresh cookie. Login, registration, Google code exchange or token sign-in, refresh and logout POSTs include credentials and `X-RiftNet-Session: cookie`. Browser session responses omit `refresh_token`. Logout also sends the bearer token. Other HTTP requests omit cookies.
- Before rendering the router, the browser posts `{}` to `/auth/refresh`. A temporary failure shows a retry screen. The Google callback skips restore so it can consume its PKCE verifier from session storage. The UI and API need compatible cookie settings and credentialed CORS. Use the same hostname for both on localhost.
- Web Locks serialize changes to the cookie where supported. A non-secret change marker in local storage tells other tabs to reload on login or logout, dropping cached account data. If logout cannot reach the API, the signed-out marker suppresses automatic restore on that origin until the next login. It cannot revoke the server session. Blocking local storage prevents that marker from working. An account mismatch during rotation forces a reload before requests can run under the new account.
- HttpOnly protects the refresh token from JavaScript reads. A script running in the app can still use the live session.
- The bundled Electron app restores the session before routing. Only its main frame can request a session read, replacement or removal. The main process encrypts the token pair, expiry and user with [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) in `userData/session.bin`. Synchronous IPC and file operations order saves and logout across reloads, at the cost of potentially blocking the UI during keychain or disk access.
- The Vite desktop server uses memory only. Unavailable encryption and Linux backends other than libsecret or KWallet cause the saved session to be discarded. A decryption or write error disables persistence for that window and attempts to remove the old file. If the OS prevents both deletion and truncation, encrypted data may remain. Temporary files are never restored.
- Android keeps its existing Keystore-backed storage (`mobile/src/api/session.ts`).
