import { api as call, check, finish, newUser } from "./client.ts";

interface ApiJson {
  code?: string;
  state?: string;
  friends?: unknown[];
  id?: string;
}
const api = call<ApiJson & ApiJson[]>;

const ana = await newUser("ana");
const bob = await newUser("bob");

await api(ana.token, "POST", "/friends/requests", { username: bob.username });
let r = await api(bob.token, "POST", `/friends/requests/${ana.id}/accept`);
check("ana and bob are friends", r.status === 200 && r.json.state === "friend");

r = await api(bob.token, "PUT", `/blocks/${ana.id}`);
check("bob blocks ana", r.status === 200 && r.json.id === ana.id, `${r.status}`);
r = await api(bob.token, "PUT", `/blocks/${bob.id}`);
check("blocking yourself → 400", r.status === 400 && r.json.code === "cannot_target_self");

r = await api(ana.token, "GET", "/friends");
check("the friendship is gone", r.json.friends?.length === 0);
r = await api(bob.token, "GET", "/blocks");
check("bob's block list has ana", r.json.length === 1 && r.json[0]?.id === ana.id);
r = await api(ana.token, "GET", "/blocks");
check("ana can't see she was blocked", r.json.length === 0);

for (const [from, to] of [
  [ana, bob],
  [bob, ana],
] as const) {
  r = await api(from.token, "POST", "/friends/requests", { username: to.username });
  check(
    `${from.username.slice(0, 3)} → ${to.username.slice(0, 3)} request fails`,
    r.status === 400 && r.json.code === "friend_request_failed",
  );
}

r = await api(ana.token, "POST", "/reports", { user_id: bob.id, reason: "nope" });
check("bad reason → 400", r.status === 400 && r.json.code === "bad_reason");
r = await api(ana.token, "POST", "/reports", { user_id: bob.id, reason: "spam", note: "test" });
check("ana reports bob → 204", r.status === 204);

r = await api(bob.token, "DELETE", `/blocks/${ana.id}`);
check("bob unblocks ana → 204", r.status === 204);
r = await api(ana.token, "POST", "/friends/requests", { username: bob.username });
check("requests work again", r.status === 200 && r.json.state === "outgoing");

finish();
