import { create } from "@bufbuild/protobuf";

import { PingSchema } from "../../../client/src/gen/v1/envelope_pb.ts";
import { PresenceStatus } from "../../../client/src/gen/v1/presence_pb.ts";
import { api, check, connect, type Connection, finish, newUser, sleep } from "./client.ts";

async function open(token: string) {
  const socket = await connect(token);
  // INVARIANT: authOk precedes presence registration. The request loop starts after registration.
  await socket.request({ case: "ping", value: create(PingSchema) });
  return socket;
}

const about = (pushes: Connection["pushes"], id: string) =>
  pushes
    .flatMap((e) => (e.payload.case === "presenceUpdated" ? [e.payload.value] : []))
    .filter((p) => p.userId.toString() === id)
    .map((p) => PresenceStatus[p.status]);
const setIdle = (idle: boolean) => ({
  case: "setIdle" as const,
  value: { $typeName: "app.v1.SetIdle" as const, idle },
});
async function presence(sock: Connection, ids: string[]) {
  const reply = await sock.request({
    case: "getPresence",
    value: { $typeName: "app.v1.GetPresence", userIds: ids.map(BigInt) },
  });
  return reply.case === "presences"
    ? reply.value.presences.map((p) => `${p.userId}:${PresenceStatus[p.status]}`)
    : [`error ${reply.case}`];
}

const ana = await newUser("ana");
const bob = await newUser("bob");
const dan = await newUser("dan");
await api(ana.token, "POST", "/friends/requests", { username: bob.username });
check(
  "ana and bob are friends",
  (await api(bob.token, "POST", `/friends/requests/${ana.id}/accept`)).status === 200,
);

const bobSock = await open(bob.token);
const danSock = await open(dan.token);
await sleep(300);

const ana1 = await open(ana.token);
await sleep(300);
check(
  "ana online → bob told",
  about(bobSock.pushes, ana.id).join() === "ONLINE",
  about(bobSock.pushes, ana.id).join(),
);
check("stranger dan told nothing", about(danSock.pushes, ana.id).length === 0);

const ana2 = await open(ana.token);
await ana1.request(setIdle(true));
await sleep(300);
check(
  "2nd device + one idle: no new push",
  about(bobSock.pushes, ana.id).join() === "ONLINE",
  about(bobSock.pushes, ana.id).join(),
);

await ana2.request(setIdle(true));
await sleep(300);
check(
  "all devices idle → idle",
  about(bobSock.pushes, ana.id).join() === "ONLINE,IDLE",
  about(bobSock.pushes, ana.id).join(),
);
check("ana's other device told too", about(ana1.pushes, ana.id).includes("IDLE"));

const seen = await presence(bobSock, [ana.id, dan.id]);
check("bob sees ana idle, not dan", seen.join() === `${ana.id}:IDLE`, seen.join());
check("dan sees nothing", (await presence(danSock, [ana.id])).length === 0);

ana1.stop();
await sleep(300);
check(
  "closing one device: still idle",
  about(bobSock.pushes, ana.id).join() === "ONLINE,IDLE",
  about(bobSock.pushes, ana.id).join(),
);
ana2.stop();
await sleep(300);
check(
  "last device closed → offline",
  about(bobSock.pushes, ana.id).join() === "ONLINE,IDLE,OFFLINE",
  about(bobSock.pushes, ana.id).join(),
);

bobSock.stop();
danSock.stop();
finish();
