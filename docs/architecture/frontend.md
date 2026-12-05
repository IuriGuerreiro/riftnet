# Frontend

One React codebase for desktop (Tauri) and web. The Android app lives in `mobile/` (React Native); see [tech-stack](tech-stack.md).

## Stack

| Library                   | Job                                               |
| ------------------------- | ------------------------------------------------- |
| **React + TypeScript**    | UI                                                |
| **Vite**                  | Dev server and build                              |
| **Tailwind CSS v4**       | Styling (mandatory)                               |
| **TanStack Router**       | Pages, type-safe routes                           |
| **TanStack Query**        | Data from the API: caching, loading, errors       |
| **Zustand**               | Small app-wide state (auth status, current call)  |
| **React Hook Form + Zod** | Forms + validation before sending                 |
| `fetch` (small wrapper)   | HTTP calls. No Axios: the API is mostly WebSocket |
| `@bufbuild/protobuf`      | WebSocket messages (generated from `proto/`)      |

## Where does what go

```mermaid
flowchart TD
    UI["📄 Page / component"] -->|server data| Q["TanStack Query hook<br/>src/api/*.ts"]
    UI -->|app state| S["Zustand store<br/>src/stores/*.ts"]
    UI -->|forms| F["React Hook Form + Zod schema<br/>src/schemas/*.ts, libs/client-core"]
    Q --> H["http.ts / ws client"]
    H --> API["API over HTTP / WebSocket"]
    UI --> P["Platform adapters<br/>desktop: Tauri commands<br/>web: browser APIs"]
```

**Rules for the team:**

1. Data from the API → a **TanStack Query** hook. Never `fetch` inside a component.
2. App-wide state → a **Zustand** store. Local UI state stays in `useState`.
3. Every form has a **Zod** schema. The same schema validates before sending.
4. Pages live in `src/routes/`. One file per page; the route tree is in `src/router.tsx`.
5. Styling is **Tailwind classes only**. No CSS files besides `index.css`.

## Folders

```text
client/src/
  routes/        pages (TanStack Router)
  components/    reusable UI pieces
  features/      feature-specific components and hooks
  call/          media transport and call helpers
  lib/           shared client utilities
  api/           Query hooks + http client
  stores/        Zustand stores
  schemas/       Zod schemas used only by the client
  platform/      desktop vs web differences
  gen/           generated protobuf types (don't edit)
```

`libs/client-core/` is the shared TypeScript core for desktop, web and mobile, and the base for the SDK: API types, the auth and profile Zod schemas, the auth store and the HTTP client. Each app passes in its own server URL and storage. Keep DOM, Tauri and React Native code out of it.

## Auth in the UI

```mermaid
stateDiagram-v2
    [*] --> LoggedOut
    LoggedOut --> LoggedIn: login / register
    LoggedIn --> NeedsUsername: user.username is empty
    NeedsUsername --> Ready: username set
    LoggedIn --> Ready: has username
    Ready --> LoggedOut: logout / refresh failed
```

The router sends you to the right page for each state: `/login`, `/username`, `/`.

- The HTTP client (`libs/client-core/src/http.ts`, set up in `src/api/http.ts`) adds the token and **refreshes automatically** (before expiry, and once on a 401).
- If refresh fails, the auth store is cleared and the app goes back to `/login`.
- Tokens live in `localStorage` for now (`src/stores/auth.ts`, built on the shared auth store). TODO: OS keychain on desktop.
