import { mock } from "bun:test";
import assert from "node:assert/strict";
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

mock.module("server-only", () => ({}));
mock.module("@streamystats/database", () => ({
  getMergedUserTarget: async () => null,
}));
mock.module("../db/server", () => ({
  getServers: async () => [server],
  getServer: async () => server,
}));
globalThis.fetch = mock(async () => new Response(null, { status: 401 }));
console.warn = () => {};
console.error = () => {};

const { proxy } = await import("../../proxy");

function request(path: string, sso: { secret?: string; user?: string } = {}) {
  const headers = new Headers({ accept: "text/html" });
  if (sso.secret) headers.set("x-streamystats-sso-secret", sso.secret);
  if (sso.user) headers.set("x-auth-user", sso.user);
  return new NextRequest(`http://localhost${path}`, { headers });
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

process.exit(0);
