import { mock } from "bun:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

// lib/utils.ts reads the base path once at import, so it is set first.
process.env.NEXT_PUBLIC_BASE_PATH = "/s";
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

const { proxy } = await import("../../proxy");

const headers = new Headers({
  accept: "text/html",
  "x-streamystats-sso-secret": "proxy-secret",
  "x-auth-user": "Melany",
});
const response = await proxy(
  new NextRequest("http://localhost/s/servers/1/history?page=2", {
    headers,
    nextConfig: { basePath: "/s" },
  }),
);
assert.equal(response.status, 307);
const target = new URL(response.headers.get("location") ?? "");
// The sign-on route lives under the base path, but `next` must not repeat it:
// the route adds the base path again when it redirects there.
assert.equal(target.pathname, "/s/api/auth/sso");
assert.equal(target.searchParams.get("serverId"), "1");
assert.equal(target.searchParams.get("next"), "/servers/1/history?page=2");

process.exit(0);
