import assert from "node:assert/strict";

import { create, fromBinary, toBinary } from "@bufbuild/protobuf";

import {
  AuthenticateSchema,
  type Envelope,
  EnvelopeSchema,
} from "../../../client/src/gen/v1/envelope_pb.ts";

export type Payload = Envelope["payload"];

export const HTTP = process.env.API_HTTP ?? "http://127.0.0.1:7100";
export const wsUrl = (http: string) => http.replace(/^http/, "ws") + "/ws";
export const WS = wsUrl(HTTP);

let failed = 0;
export const check = (name: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) failed++;
};
export function finish(): never {
  console.log(failed ? `\n${failed} failed` : "\nall good");
  process.exit(failed ? 1 : 0);
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export async function api<T = unknown>(
  token: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const res = await fetch(HTTP + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as T };
}

export async function newUser(prefix: string) {
  const username = `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const { status, json } = await api<{ access_token: string; user: { id: string } }>(
    "",
    "POST",
    "/auth/register",
    {
      email: `${username}@test.local`,
      password: "Password1!",
      device: { name: "smoke", platform: "web" },
    },
  );
  assert.equal(status, 200, `register ${username}`);
  const token = json.access_token;
  const named = await api(token, "PUT", "/me/username", { username });
  check(`register + username ${username}`, named.status === 200);
  return { token, id: json.user.id, username };
}

export const auth = (accessToken: string) => ({
  case: "authenticate" as const,
  value: create(AuthenticateSchema, { accessToken }),
});

export function openSocket(url = WS) {
  const ws = new WebSocket(url);
  ws.binaryType = "arraybuffer";
  return ws;
}
export const send = (ws: WebSocket, id: bigint, payload: Payload) =>
  ws.send(toBinary(EnvelopeSchema, create(EnvelopeSchema, { id, payload })));
export const decode = (ev: MessageEvent) =>
  fromBinary(EnvelopeSchema, new Uint8Array(ev.data as ArrayBuffer));

export async function connect(token: string, url = WS) {
  const ws = openSocket(url);
  const pushes: Envelope[] = [];
  const waiting = new Map<bigint, (payload: Payload) => void>();
  let lastId = 0n;
  ws.onmessage = (ev) => {
    const env = decode(ev);
    const reply = waiting.get(env.id);
    if (reply) reply(env.payload);
    else pushes.push(env);
  };
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error("WebSocket failed"));
  });
  const request = (payload: Payload) =>
    new Promise<Payload>((resolve, reject) => {
      const id = ++lastId;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(`Timeout: ${payload.case}`));
      }, 10_000);
      waiting.set(id, (reply) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(reply);
      });
      send(ws, id, payload);
    });
  assert.equal((await request(auth(token))).case, "authOk");
  return { ws, pushes, request, stop: () => ws.close() };
}
export type Connection = Awaited<ReturnType<typeof connect>>;
