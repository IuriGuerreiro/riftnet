import "./index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { restoreSession } from "./api/http";
import { router } from "./router";

const queryClient = new QueryClient();

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("#root element missing");

const root = createRoot(rootEl);
void restoreSession().then(
  () =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    ),
  () =>
    root.render(
      <main className="grid h-full place-content-center gap-4 text-center">
        <p>Couldn't restore your session. Check your connection.</p>
        <button className="text-brand-text" onClick={() => window.location.reload()}>
          Try again
        </button>
      </main>,
    ),
);
