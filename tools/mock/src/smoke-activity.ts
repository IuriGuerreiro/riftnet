import assert from "node:assert/strict";

import { create } from "@bufbuild/protobuf";

import { CreateGroupSchema, OpenDmSchema } from "../../../client/src/gen/v1/conversations_pb.ts";
import {
  GetActivitiesSchema,
  JoinFriendCallSchema,
  SetActivitySchema,
} from "../../../client/src/gen/v1/presence_pb.ts";
import { api, connect, type Connection, newUser } from "./client.ts";

const sockets: Connection[] = [];
async function open(token: string) {
  const socket = await connect(token);
  sockets.push(socket);
  return socket;
}
async function read(socket: Connection, ids: string[]) {
  const reply = await socket.request({
    case: "getActivities",
    value: create(GetActivitiesSchema, { userIds: ids.map(BigInt) }),
  });
  assert.equal(reply.case, "activities");
  return reply.value.activities;
}
const deadline = setTimeout(() => {
  console.error("Activity smoke exceeded 90 seconds");
  process.exit(1);
}, 90_000);
try {
  const ana = await newUser("actana");
  const bob = await newUser("actbob");
  const cat = await newUser("actcat");
  const [a, b, c] = await Promise.all([open(ana.token), open(bob.token), open(cat.token)]);
  assert.equal(
    (await api(ana.token, "POST", "/friends/requests", { username: bob.username })).status,
    200,
  );
  await a.request({
    case: "setActivity",
    value: create(SetActivitySchema, { label: "Minecraft" }),
  });
  assert.equal((await read(b, [ana.id])).length, 0, "Pending friends cannot read activity");
  assert.equal((await api(bob.token, "POST", `/friends/requests/${ana.id}/accept`)).status, 200);
  const playing = await read(b, [ana.id]);
  assert.equal(playing[0]?.label, "Minecraft");
  assert.equal(playing[0].streaming, false);
  assert.equal(playing[0].joinable, false);
  console.log("✓ Playing is visible to accepted friends only");
  assert.equal(
    (await api(ana.token, "PUT", "/me/settings/presence", { presence: "invisible" })).status,
    200,
  );
  assert.equal((await read(b, [ana.id])).length, 0, "Invisible users must not leak activity");
  assert.equal(
    (
      await b.request({
        case: "joinFriendCall",
        value: create(JoinFriendCallSchema, { friendId: BigInt(ana.id), sdpOffer: "" }),
      })
    ).case,
    "error",
  );
  assert.equal(
    (await api(ana.token, "PUT", "/me/settings/presence", { presence: "online" })).status,
    200,
  );
  assert.equal((await read(b, [ana.id]))[0]?.label, "Minecraft");
  console.log("✓ Invisible hides activity and denies friend-call discovery");

  const dm = await c.request({
    case: "openDm",
    value: create(OpenDmSchema, { username: ana.username }),
  });
  assert.equal(dm.case, "conversation");
  assert.equal((await read(c, [ana.id])).length, 0, "DM membership does not disclose activity");
  const denied = await c.request({
    case: "joinFriendCall",
    value: create(JoinFriendCallSchema, { friendId: BigInt(ana.id), sdpOffer: "" }),
  });
  assert.equal(denied.case, "error");
  console.log("✓ DM-only users cannot read activity or resolve a friend's call");
  const invalid = await a.request({
    case: "setActivity",
    value: create(SetActivitySchema, { label: "x".repeat(101) }),
  });
  assert.equal(invalid.case, "error");
  const group = await a.request({
    case: "createGroup",
    value: create(CreateGroupSchema, {
      name: "Activity smoke",
      usernames: [bob.username, cat.username],
    }),
  });
  assert.equal(group.case, "conversation");
  await a.request({ case: "setActivity", value: create(SetActivitySchema, { label: "" }) });
  assert.equal((await read(b, [ana.id])).length, 0);
  console.log("✓ Opt-out clears activity");
  await a.request({
    case: "setActivity",
    value: create(SetActivitySchema, { label: "Minecraft" }),
  });
  assert.equal((await api(ana.token, "DELETE", `/friends/${bob.id}`)).status, 204);
  assert.equal(
    (await read(b, [ana.id])).length,
    0,
    "Shared group does not preserve activity access after unfriend",
  );
  console.log("✓ Unfriend revokes activity despite a shared group");
  assert.equal(
    (await api(ana.token, "POST", "/friends/requests", { username: bob.username })).status,
    200,
  );
  assert.equal((await api(bob.token, "POST", `/friends/requests/${ana.id}/accept`)).status, 200);
  const a2 = await open(ana.token);
  a.ws.close();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    (await read(b, [ana.id])).length,
    0,
    "Another online device must not retain the closed device's activity",
  );
  await a2.request({
    case: "setActivity",
    value: create(SetActivitySchema, { label: "Other game" }),
  });
  assert.equal((await read(b, [ana.id]))[0]?.label, "Other game");
  console.log("✓ Activity follows its connection across devices and disconnects");
} finally {
  clearTimeout(deadline);
  for (const socket of sockets) socket.stop();
}
