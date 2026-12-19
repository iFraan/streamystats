import { mock } from "bun:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

process.env.SSO_USER_HEADER = "X-Auth-User";
process.env.SSO_PROXY_SECRET = "proxy-secret";

type Server = { id: number; name: string };
type SessionUser = { id: string; serverId: number; ssoUser?: string };
type AuthArgs = {
  server: unknown;
  username: string;
  device: { id: string; name: string };
  refuse?: (userId: string) => Promise<string | null>;
};
type AuthResult =
  | { ok: true; auth: { AccessToken: string } }
  | { ok: false; error: string };

// Each scenario resets this; the mocks below read from it.
const state = {
  servers: [] as Server[],
  session: null as SessionUser | null,
  serverWithSecrets: true,
  merged: false,
  authResult: { ok: true, auth: { AccessToken: "t" } } as AuthResult,
  authThrows: false,
  startRefusal: undefined as { error: string } | undefined,
  authCalls: [] as AuthArgs[],
  startCalls: [] as number[],
  mergeCalls: [] as { serverId: number; userId: string }[],
};

function reset() {
  state.servers = [
    { id: 1, name: "One" },
    { id: 2, name: "Two" },
  ];
  state.session = null;
  state.serverWithSecrets = true;
  state.merged = false;
  state.authResult = { ok: true, auth: { AccessToken: "t" } };
  state.authThrows = false;
  state.startRefusal = undefined;
  state.authCalls = [];
  state.startCalls = [];
  state.mergeCalls = [];
}

mock.module("server-only", () => ({}));
mock.module("@streamystats/database", () => ({
  getMergedUserTarget: async (args: { serverId: number; userId: string }) => {
    state.mergeCalls.push(args);
    return state.merged ? { id: "target" } : null;
  },
}));
mock.module("../db/server", () => ({
  getServers: async () => state.servers,
  getServerWithSecrets: async ({ serverId }: { serverId: number }) =>
    state.serverWithSecrets ? { id: serverId, apiKey: "k" } : null,
}));
mock.module("../session", () => ({ getSession: async () => state.session }));
mock.module("../sso", () => ({
  authenticateAsUser: async (args: AuthArgs) => {
    state.authCalls.push(args);
    if (state.authThrows) throw new Error("ECONNREFUSED");
    return state.authResult;
  },
}));
mock.module("../start-session", () => ({
  startSession: async (serverId: number) => {
    state.startCalls.push(serverId);
    return state.startRefusal;
  },
}));
mock.module("../secure-cookies", () => ({
  shouldUseSecureCookies: async () => true,
}));
console.warn = () => {};
console.error = () => {};

const { GET } = await import("../../app/api/auth/sso/route");

const proxied = {
  "x-streamystats-sso-secret": "proxy-secret",
  "x-auth-user": "Melany",
};

// The address Next.js listens on in Docker: an absolute redirect built from
// it would send the browser somewhere it can't reach.
function get(
  query: string,
  opts: { headers?: Record<string, string>; cookies?: string } = {},
) {
  const headers = new Headers(opts.headers ?? proxied);
  if (opts.cookies) headers.set("cookie", opts.cookies);
  return GET(
    new NextRequest(`http://0.0.0.0:3000/api/auth/sso?${query}`, { headers }),
  );
}

function location(response: Response) {
  assert.equal(response.status, 307);
  return response.headers.get("location") ?? "";
}

const ATTEMPT = "streamystats-sso-attempt=1";
const failed1 = "/servers/1/login?sso=failed";

// Without the proxy's secret and a user, the route doesn't exist.
reset();
for (const headers of [
  {},
  { "x-auth-user": "Melany" },
  { "x-streamystats-sso-secret": "proxy-secret" },
  { "x-streamystats-sso-secret": "nope", "x-auth-user": "Melany" },
]) {
  const response = await get("serverId=1", { headers });
  assert.equal(response.status, 404);
}

// No servers yet: setup.
reset();
state.servers = [];
assert.equal(location(await get("serverId=1")), "/setup");

// First hop: count the attempt and come back with probe=1.
reset();
let response = await get("serverId=1&next=/servers/1/history");
assert.equal(
  location(response),
  "/api/auth/sso?serverId=1&next=%2Fservers%2F1%2Fhistory&probe=1",
);
const [attemptCookie, ...otherCookies] = response.headers.getSetCookie();
assert.equal(otherCookies.length, 0);
assert.match(attemptCookie ?? "", /^streamystats-sso-attempt=1;/);
for (const attribute of [
  /; Path=\/(;|$)/,
  /; Max-Age=120(;|$)/,
  /; HttpOnly(;|$)/i,
  /; SameSite=lax(;|$)/i,
  /; Secure(;|$)/i,
]) {
  assert.match(attemptCookie ?? "", attribute);
}
assert.equal(state.authCalls.length, 0);

// The count goes up with each attempt...
response = await get("serverId=1", {
  cookies: "streamystats-sso-attempt=2",
});
assert.match(response.headers.getSetCookie()[0] ?? "", /=3;/);
// ...and stops at the limit.
response = await get("serverId=1", {
  cookies: "streamystats-sso-attempt=3",
});
assert.equal(location(response), failed1);
assert.equal(response.headers.getSetCookie().length, 0);

// A probe without the cookie means the browser doesn't keep it.
reset();
assert.equal(location(await get("serverId=1&probe=1")), failed1);
assert.equal(state.authCalls.length, 0);

// The happy path signs on, starts the session and goes to `next`.
reset();
response = await get("serverId=2&next=/servers/2/history&probe=1", {
  cookies: ATTEMPT,
  headers: { ...proxied, "user-agent": "Mozilla/5.0 Firefox/120.0" },
});
assert.equal(location(response), "/servers/2/history");
assert.equal(state.authCalls.length, 1);
const [call] = state.authCalls;
assert.ok(call);
assert.deepEqual(call.server, { id: 2, apiKey: "k" });
assert.equal(call.username, "Melany");
assert.equal(call.device.name, "Firefox");
assert.match(call.device.id, /^[0-9a-f-]{36}$/);
assert.deepEqual(state.startCalls, [2]);

// The refuse callback asks about a merge on this server for that user.
assert.ok(call.refuse);
assert.equal(await call.refuse("u-1"), null);
state.merged = true;
assert.match((await call.refuse("u-1")) ?? "", /merged/);
assert.deepEqual(state.mergeCalls, [
  { serverId: 2, userId: "u-1" },
  { serverId: 2, userId: "u-1" },
]);

// `next` falls back to the dashboard, and an API path isn't a page.
reset();
for (const query of ["serverId=1", "serverId=1&next=/api/auth/sso"]) {
  response = await get(`${query}&probe=1`, { cookies: ATTEMPT });
  assert.equal(location(response), "/servers/1/dashboard");
}
// An unknown server falls back to the first one.
response = await get("serverId=99&probe=1", { cookies: ATTEMPT });
assert.equal(location(response), "/servers/1/dashboard");
assert.deepEqual(state.startCalls, [1, 1, 1]);

// Each way the sign-on can fail ends on the password form.
async function expectFailed(setup: () => void) {
  reset();
  setup();
  const result = await get("serverId=1&probe=1", { cookies: ATTEMPT });
  assert.equal(location(result), failed1);
}
await expectFailed(() => {
  state.serverWithSecrets = false;
});
assert.equal(state.authCalls.length, 0);
await expectFailed(() => {
  state.authResult = { ok: false, error: "refused" };
});
assert.equal(state.startCalls.length, 0);
await expectFailed(() => {
  state.startRefusal = { error: "merged" };
});
await expectFailed(() => {
  state.authThrows = true;
});

// Already signed in here as this user: straight to `next`, no new device.
reset();
state.session = { id: "u-1", serverId: 1, ssoUser: "melany" };
response = await get("serverId=1&next=/servers/1/history", {
  cookies: "streamystats-token=t",
});
assert.equal(location(response), "/servers/1/history");
assert.equal(response.headers.getSetCookie().length, 0);
assert.equal(state.authCalls.length, 0);

// A different user, another server or a missing token all sign on again.
const bypasses: [SessionUser, string, string][] = [
  [{ id: "u-1", serverId: 1, ssoUser: "alice" }, "1", "streamystats-token=t"],
  [{ id: "u-1", serverId: 1, ssoUser: "melany" }, "2", "streamystats-token=t"],
  [{ id: "u-1", serverId: 1, ssoUser: "melany" }, "1", "other=x"],
];
for (const [session, serverId, cookies] of bypasses) {
  reset();
  state.session = session;
  response = await get(`serverId=${serverId}&probe=1`, {
    cookies: `${cookies}; ${ATTEMPT}`,
  });
  assert.equal(location(response), `/servers/${serverId}/dashboard`);
  assert.equal(state.authCalls.length, 1);
}

process.exit(0);
