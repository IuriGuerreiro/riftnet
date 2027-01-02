import { FriendState } from "../../../client/src/gen/v1/friends_pb.ts";
import { api as call, check, connect, finish, newUser, sleep } from "./client.ts";

interface Entry {
  user: { id: string; username: string };
}
interface ApiJson {
  state?: string;
  code?: string;
  friends: Entry[];
  incoming: Entry[];
  outgoing: Entry[];
}
const api = call<ApiJson>;

async function listen(token: string) {
  const { pushes, stop } = await connect(token);
  const updates = () =>
    pushes.flatMap((e) => (e.payload.case === "friendUpdated" ? [e.payload.value] : []));
  return { updates, stop };
}

const ana = await newUser("ana");
const bob = await newUser("bob");
const carl = await newUser("carl");
const bobSocket = await listen(bob.token);
const anaSocket = await listen(ana.token);

let r = await api(ana.token, "POST", "/friends/requests", { username: bob.username });
check("ana → bob request", r.status === 200 && r.json.state === "outgoing", `${r.status}`);
await sleep(300);
const pushToBob = bobSocket.updates().at(-1);
check(
  "bob gets a live INCOMING push",
  pushToBob?.state === FriendState.INCOMING && pushToBob.user?.username === ana.username,
);

r = await api(bob.token, "GET", "/friends");
check(
  "bob sees ana in incoming",
  r.json.incoming.length === 1 && r.json.incoming[0]?.user.id === ana.id,
);
r = await api(ana.token, "GET", "/friends");
check("ana sees bob in outgoing", r.json.outgoing.length === 1);

r = await api(ana.token, "POST", "/friends/requests", { username: bob.username });
check("retry returns the pending request", r.status === 200 && r.json.state === "outgoing");
r = await api(ana.token, "POST", "/friends/requests", { username: ana.username });
check("self → 400 cannot_friend_self", r.status === 400 && r.json.code === "cannot_friend_self");
r = await api(ana.token, "POST", "/friends/requests", { username: "nobody_here_404" });
check("unknown → 400 user_not_found", r.status === 400 && r.json.code === "user_not_found");
r = await api(ana.token, "POST", `/friends/requests/${bob.id}/accept`);
check("sender can't accept own request → 404", r.status === 404);

r = await api(bob.token, "POST", `/friends/requests/${ana.id}/accept`);
check("bob accepts", r.status === 200 && r.json.state === "friend");
await sleep(300);
check(
  "retry sends no duplicate incoming notification",
  bobSocket.updates().filter((push) => push.state === FriendState.INCOMING).length === 1,
);
check("ana gets a live FRIEND push", anaSocket.updates().at(-1)?.state === FriendState.FRIEND);
r = await api(ana.token, "GET", "/friends");
check(
  "ana's friends list has bob",
  r.json.friends.length === 1 && r.json.friends[0]?.user.username === bob.username,
);

await api(carl.token, "POST", "/friends/requests", { username: ana.username });
r = await api(ana.token, "DELETE", `/friends/requests/${carl.id}`);
check("ana declines carl → 204", r.status === 204);
await api(carl.token, "POST", "/friends/requests", { username: ana.username });
r = await api(carl.token, "DELETE", `/friends/requests/${ana.id}`);
check("carl cancels → 204", r.status === 204);
r = await api(carl.token, "GET", "/friends");
check("carl has nothing pending", r.json.outgoing.length === 0);

await api(carl.token, "POST", "/friends/requests", { username: bob.username });
r = await api(bob.token, "POST", "/friends/requests", { username: carl.username });
check("requesting back accepts", r.status === 200 && r.json.state === "friend");

r = await api(bob.token, "DELETE", `/friends/requests/${ana.id}`);
check("remove-request on a friend → 404", r.status === 404);
r = await api(bob.token, "DELETE", `/friends/${ana.id}`);
check("bob removes ana → 204", r.status === 204);
await sleep(300);
check("ana gets a live NONE push", anaSocket.updates().at(-1)?.state === FriendState.NONE);
r = await api(ana.token, "GET", "/friends");
check(
  "ana's list is empty",
  r.json.friends.length + r.json.incoming.length + r.json.outgoing.length === 0,
);

bobSocket.stop();
anaSocket.stop();
finish();
