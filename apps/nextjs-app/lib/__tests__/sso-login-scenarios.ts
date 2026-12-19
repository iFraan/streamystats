import { mock } from "bun:test";
import assert from "node:assert/strict";

mock.module("server-only", () => ({}));

const server = {
  apiKey: "server-api-key",
  url: "http://public.invalid",
  internalUrl: "http://jellyfin.invalid/",
};
const device = { id: "device-1", name: "Firefox on Linux" };

type Call = { method: string; path: string; auth: string; body: string };
type Fake = {
  users?: unknown;
  usersStatus?: number;
  initiateStatus?: number;
  authorize?: unknown;
  authenticatedUserId?: string;
};

let calls: Call[] = [];

function fakeJellyfin(fake: Fake) {
  calls = [];
  globalThis.fetch = mock(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      assert.equal(url.host, "jellyfin.invalid");
      const auth = new Headers(init?.headers).get("authorization") ?? "";
      const body = typeof init?.body === "string" ? init.body : "";
      calls.push({
        method: init?.method ?? "GET",
        path: `${url.pathname}${url.search}`,
        auth,
        body,
      });
      switch (url.pathname) {
        case "/Users":
          return Response.json(
            fake.users ?? [
              { Id: "u-mel", Name: "Melany", Policy: { IsDisabled: false } },
              { Id: "u-fran", Name: "Fran", Policy: { IsDisabled: false } },
              { Id: "u-off", Name: "Old", Policy: { IsDisabled: true } },
            ],
            { status: fake.usersStatus ?? 200 },
          );
        case "/QuickConnect/Initiate":
          if (fake.initiateStatus) {
            return new Response(null, { status: fake.initiateStatus });
          }
          return Response.json({ Code: "123456", Secret: "qc-secret" });
        case "/QuickConnect/Authorize":
          return Response.json(fake.authorize ?? true);
        case "/Users/AuthenticateWithQuickConnect":
          return Response.json({
            AccessToken: "user-token",
            User: {
              Id: fake.authenticatedUserId ?? "u-mel",
              Name: "Melany",
              Policy: { IsAdministrator: false },
            },
          });
        default:
          throw new Error(`Unexpected Jellyfin call ${url.pathname}`);
      }
    },
  );
}

const { authenticateAsUser } = await import("../sso");

// The happy path: a case-insensitive match, approved with the API key.
fakeJellyfin({});
const result = await authenticateAsUser({ server, username: "melany", device });
assert.deepEqual(result, {
  ok: true,
  auth: {
    AccessToken: "user-token",
    User: { Id: "u-mel", Name: "Melany", Policy: { IsAdministrator: false } },
  },
});
assert.deepEqual(
  calls.map((c) => `${c.method} ${c.path}`),
  [
    "GET /Users?isDisabled=false",
    "POST /QuickConnect/Initiate",
    "POST /QuickConnect/Authorize?code=123456&userId=u-mel",
    "POST /Users/AuthenticateWithQuickConnect",
  ],
);
const [listUsers, initiate, authorize, authenticate] = calls;
assert.ok(listUsers.auth.includes('Token="server-api-key"'));
// The token is bound to the device that starts Quick Connect, so that call
// carries the browser's device and must not carry the server's API key.
assert.ok(initiate.auth.includes('DeviceId="device-1"'));
assert.ok(!initiate.auth.includes("Token="));
assert.ok(authorize.auth.includes('Token="server-api-key"'));
assert.equal(authenticate.auth, "");
assert.equal(authenticate.body, JSON.stringify({ Secret: "qc-secret" }));

async function expectFailure(fake: Fake, username: string, error: RegExp) {
  fakeJellyfin(fake);
  const outcome = await authenticateAsUser({ server, username, device });
  assert.equal(outcome.ok, false, `${username} must not sign in`);
  if (!outcome.ok) assert.match(outcome.error, error);
}

// No Quick Connect request is started for a user who can't sign in.
await expectFailure({}, "nobody", /No single enabled Jellyfin user/);
assert.equal(calls.length, 1);
await expectFailure({}, "old", /No single enabled Jellyfin user/);
assert.equal(calls.length, 1);
await expectFailure(
  {
    users: [
      { Id: "a", Name: "Mel" },
      { Id: "b", Name: "MEL" },
    ],
  },
  "mel",
  /No single enabled Jellyfin user/,
);
await expectFailure({ usersStatus: 401 }, "melany", /401 listing users/);
await expectFailure(
  { users: { nope: true } },
  "melany",
  /Unexpected user list/,
);
await expectFailure(
  { initiateStatus: 401 },
  "melany",
  /Quick Connect is not enabled/,
);
await expectFailure({ authorize: false }, "melany", /refused to approve/);
// Should Jellyfin ever hand back someone else, the session must not start.
await expectFailure(
  { authenticatedUserId: "u-fran" },
  "melany",
  /different user/,
);

// A refusal stops before Quick Connect creates a device for the user, and
// it is asked about the user Jellyfin matched, not the name the proxy sent.
fakeJellyfin({});
const refusedFor: string[] = [];
const refused = await authenticateAsUser({
  server,
  username: "MELANY",
  device,
  refuse: async (userId) => {
    refusedFor.push(userId);
    return "account was merged";
  },
});
assert.deepEqual(refused, { ok: false, error: "account was merged" });
assert.deepEqual(refusedFor, ["u-mel"]);
assert.ok(!calls.some((c) => c.path.startsWith("/QuickConnect/Initiate")));

// A null answer lets the sign-on go ahead.
fakeJellyfin({});
const allowed = await authenticateAsUser({
  server,
  username: "melany",
  device,
  refuse: async () => null,
});
assert.equal(allowed.ok, true);

process.exit(0);
