import { api, auth, check, connect, finish, newUser, openSocket, send } from "./client.ts";

const { token } = await newUser("revoke");
const closeCode = (ws: WebSocket) =>
  new Promise<number>((resolve) => {
    ws.addEventListener("close", (ev) => resolve(ev.code));
    setTimeout(() => resolve(-1), 3000);
  });

const live = await connect(token);
const liveClosed = closeCode(live.ws);
const logout = await api(token, "POST", "/auth/logout");
check("logout", logout.status === 204, `${logout.status}`);

const kicked = await liveClosed;
check("open socket closed with 4003", kicked === 4003, `close ${kicked}`);
check(
  "error frame session_revoked",
  live.pushes.some((e) => e.payload.case === "error" && e.payload.value.code === "session_revoked"),
);

const again = openSocket();
again.onopen = () => send(again, 1n, auth(token));
const reconnect = await closeCode(again);
check("reconnect with the old token → 4003", reconnect === 4003, `close ${reconnect}`);

finish();
