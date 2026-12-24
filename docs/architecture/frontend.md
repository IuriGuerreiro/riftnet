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

`libs/client-core/` is reserved for future SDK work (currently just a minimal ping encoder) and is not used by the React client.

## Auth states in the UI

```mermaid
stateDiagram-v2
    [*] --> LoggedOut
    LoggedOut --> LoggedIn: login or register
    LoggedIn --> NeedsUsername: user.username is empty
    NeedsUsername --> Ready: username saved
    LoggedIn --> Ready: username already set
    Ready --> LoggedOut: logout or refresh failed
```

The router redirects based on auth state: `/login`, `/username`, or `/`.

- `src/api/http.ts` attaches the Bearer access token and refreshes automatically before expiry (and retries once on HTTP 401).
- If refresh fails, the auth store clears and redirects to `/login`.
- Access and refresh tokens are currently persisted in `localStorage` via Zustand (`src/stores/auth.ts`). The Android app keeps them encrypted with the Android Keystore (`mobile/src/api/session.ts`). Moving desktop tokens into the OS keychain is still open work.
