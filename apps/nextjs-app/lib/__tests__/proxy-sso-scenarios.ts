import { mock } from "bun:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";
import { NextRequest } from "next/server";

process.env.SESSION_SECRET = "test-only-secret";
process.env.SSO_USER_HEADER = "X-Auth-User";
process.env.SSO_PROXY_SECRET = "proxy-secret";

const server = {
  id: 1,
  name: "Jellyfin",
  url: "http://public.invalid",
  internalUrl: "http://jellyfin.invalid",
};
const otherServer = { ...server, id: 2, name: "Second" };

mock.module("server-only", () => ({}));
mock.module("@streamystats/database", () => ({
  getMergedUserTarget: async () => null,
}));
mock.module("../db/server", () => ({
  getServers: async () => [server, otherServer],
  getServer: async () => server,
}));
// Jellyfin vouches for any token as the user "u-1", the id the signed
// sessions below carry; requests without a session never get here.
globalThis.fetch = mock(async () =>
  Response.json({ Id: "u-1", Policy: { IsDisabled: false } }),
);
console.warn = () => {};
console.error = () => {};

const { proxy } = await import("../../proxy");

type Sso = { secret?: string; user?: string };
type Extra = { cookies?: Record<string, string>; headers?: HeadersInit };

function request(path: string, sso: Sso = {}, extra: Extra = {}) {
  const headers = new Headers(extra.headers);
  headers.set("accept", "text/html");
  if (sso.secret) headers.set("x-streamystats-sso-secret", sso.secret);
  if (sso.user) headers.set("x-auth-user", sso.user);
  const cookie = Object.entries(extra.cookies ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join("; ");
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(`http://localhost${path}`, { headers });
}

async function sessionCookies(claims: {
  serverId?: number;
  isAdmin?: boolean;
  ssoUser?: string;
}) {
  const token = await new SignJWT({
    id: "u-1",
    name: "Someone",
    serverId: claims.serverId ?? 1,
    isAdmin: claims.isAdmin ?? false,
    ...(claims.ssoUser ? { ssoUser: claims.ssoUser } : {}),
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("test-only-secret"));
  // A distinct token per session keeps the proxy's validation cache from
  // answering for an earlier scenario.
  return {
    "streamystats-session": token,
    "streamystats-token": `jf-${crypto.randomUUID()}`,
  };
}

const AUTH_COOKIES = [
  "streamystats-session",
  "streamystats-token",
  "streamystats-user",
];

function assertClearsAuthCookies(response: Response) {
  const cleared = response.headers
    .getSetCookie()
    .filter((c) => /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c))
    .map((c) => c.split("=", 1)[0]);
  for (const name of AUTH_COOKIES) {
    assert.ok(cleared.includes(name), `${name} must be cleared`);
  }
}

function assertPasses(response: Response) {
  assert.equal(response.headers.get("x-middleware-next"), "1");
}

const proxied = { secret: "proxy-secret", user: "Melany" };

function location(response: Response) {
  assert.equal(response.status, 307);
  return new URL(response.headers.get("location") ?? "");
}

// Without a session, a proxied request goes to the sign-on route and keeps
// the page it asked for.
let response = await proxy(request("/servers/1/history?page=2", proxied));
let target = location(response);
assert.equal(target.pathname, "/api/auth/sso");
assert.equal(target.searchParams.get("serverId"), "1");
assert.equal(target.searchParams.get("next"), "/servers/1/history?page=2");
// (a) Whatever the browser held before is dropped on the way to sign-on.
assertClearsAuthCookies(response);

// Pages outside a server sign on to the first server.
target = location(await proxy(request("/not-found", proxied)));
assert.equal(target.pathname, "/api/auth/sso");
assert.equal(target.searchParams.get("serverId"), "1");

// The password form hands over to single sign-on...
target = location(await proxy(request("/servers/1/login", proxied)));
assert.equal(target.pathname, "/api/auth/sso");
assert.equal(target.searchParams.get("next"), "/servers/1/dashboard");

// ...unless sign-on just failed, which would otherwise loop.
response = await proxy(request("/servers/1/login?sso=failed", proxied));
assert.equal(response.headers.get("x-middleware-next"), "1");

// A user header without the proxy's secret is somebody talking to the port
// directly: it gets the normal login page.
for (const sso of [{ user: "Melany" }, { user: "Melany", secret: "wrong" }]) {
  target = location(await proxy(request("/servers/1/dashboard", sso)));
  assert.equal(target.pathname, "/servers/1/login");
  response = await proxy(request("/servers/1/login", sso));
  assert.equal(response.headers.get("x-middleware-next"), "1");
}

// (b) A session the proxy's user started passes, whatever the case.
const melany = await sessionCookies({ ssoUser: "melany" });
response = await proxy(
  request("/servers/1/dashboard", proxied, { cookies: melany }),
);
assertPasses(response);
assert.ok(
  !response.headers
    .getSetCookie()
    .some((c) => c.startsWith("streamystats-sso-attempt=")),
);

// (c) A working session resets the sign-on attempt count.
response = await proxy(
  request("/servers/1/dashboard", proxied, {
    cookies: { ...melany, "streamystats-sso-attempt": "2" },
  }),
);
assertPasses(response);
assert.ok(
  response.headers
    .getSetCookie()
    .some((c) =>
      /^streamystats-sso-attempt=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(
        c,
      ),
    ),
  "the attempt cookie must be deleted",
);

// (d) Another person's session (even an admin's) on a shared browser is
// dropped and the proxy's user signs on instead.
response = await proxy(
  request(
    "/servers/1/settings",
    { secret: "proxy-secret", user: "Bob" },
    { cookies: await sessionCookies({ ssoUser: "alice", isAdmin: true }) },
  ),
);
target = location(response);
assert.equal(target.pathname, "/api/auth/sso");
assert.equal(target.searchParams.get("next"), "/servers/1/settings");
assertClearsAuthCookies(response);

// (e) A session from before sign-on was set up isn't vouched for either.
const plain = await sessionCookies({});
response = await proxy(
  request("/servers/1/dashboard", proxied, { cookies: plain }),
);
assert.equal(location(response).pathname, "/api/auth/sso");
assertClearsAuthCookies(response);

// (f) Without the proxy, such a session is just a password session.
assertPasses(
  await proxy(request("/servers/1/dashboard", {}, { cookies: plain })),
);

// (g) Prefetches never sign on: they get the normal login redirect, and the
// login page itself is served.
const prefetch = { headers: { "next-router-prefetch": "1" } };
target = location(
  await proxy(request("/servers/1/dashboard", proxied, prefetch)),
);
assert.equal(target.pathname, "/servers/1/login");
assertPasses(await proxy(request("/servers/1/login", proxied, prefetch)));

// (h) Signed in on server 1, opening server 2 signs on there, keeping the page.
target = location(
  await proxy(
    request("/servers/2/history?page=3", proxied, { cookies: melany }),
  ),
);
assert.equal(target.pathname, "/api/auth/sso");
assert.equal(target.searchParams.get("serverId"), "2");
assert.equal(target.searchParams.get("next"), "/servers/2/history?page=3");

// (i) A prefetch with someone else's session still loses it, without signing on.
response = await proxy(
  request("/servers/1/dashboard", proxied, {
    ...prefetch,
    cookies: await sessionCookies({ ssoUser: "alice" }),
  }),
);
assert.equal(location(response).pathname, "/servers/1/login");
assertClearsAuthCookies(response);

process.exit(0);
