const HTTP = process.env.API_HTTP ?? "http://127.0.0.1:7100";
let failed = 0;
const check = (name: string, ok: boolean, extra = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) failed++;
};

interface ApiJson {
  code?: string;
  state?: string;
  friends?: unknown[];
  user?: { id: string };
}

async function api(token: string, method: string, path: string, body?: unknown) {
  const res = await fetch(HTTP + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : {}) as ApiJson & ApiJson[] };
}

async function newUser(prefix: string) {
  const tag = `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const res = await fetch(`${HTTP}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `${tag}@test.local`,
      password: "Password1!",
      device: { name: "smoke", platform: "web" },
    }),
  });
  const session = (await res.json()) as { access_token: string; user: { id: string } };
  const named = await api(session.access_token, "PUT", "/me/username", { username: tag });
  check(`register + username ${tag}`, res.ok && named.status === 200);
  return { token: session.access_token, id: session.user.id, username: tag };
}

const ana = await newUser("ana");
const bob = await newUser("bob");

await api(ana.token, "POST", "/friends/requests", { username: bob.username });
let r = await api(bob.token, "POST", `/friends/requests/${ana.id}/accept`);
check("ana and bob are friends", r.status === 200 && r.json.state === "friend");

r = await api(bob.token, "PUT", `/blocks/${ana.id}`);
check("bob blocks ana", r.status === 200 && r.json.user?.id === ana.id, `${r.status}`);
r = await api(bob.token, "PUT", `/blocks/${bob.id}`);
check("blocking yourself → 400", r.status === 400 && r.json.code === "cannot_target_self");

r = await api(ana.token, "GET", "/friends");
check("the friendship is gone", r.json.friends?.length === 0);
r = await api(bob.token, "GET", "/blocks");
check("bob's block list has ana", r.json.length === 1 && r.json[0]?.user?.id === ana.id);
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

console.log(failed ? `\n${failed} failed` : "\nall good");
process.exit(failed ? 1 : 0);
