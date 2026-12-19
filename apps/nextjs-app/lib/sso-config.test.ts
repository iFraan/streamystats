import { describe, expect, test } from "bun:test";
import {
  getSsoConfig,
  getSsoUsername,
  isPrefetch,
  isSameSsoUser,
  SSO_SECRET_HEADER,
  safeNextPath,
} from "./sso-config";

const env = {
  SSO_USER_HEADER: "X-Auth-User",
  SSO_PROXY_SECRET: "proxy-secret",
  SSO_LOGOUT_URL: "https://auth.example.com/logout",
};
const config = getSsoConfig(env);

function headers(values: Record<string, string>) {
  return new Headers(values);
}

describe("getSsoConfig", () => {
  test("is off unless both the header and the secret are set", () => {
    expect(getSsoConfig({})).toBeNull();
    expect(getSsoConfig({ SSO_USER_HEADER: "X-Auth-User" })).toBeNull();
    expect(getSsoConfig({ SSO_PROXY_SECRET: "proxy-secret" })).toBeNull();
    expect(
      getSsoConfig({ SSO_USER_HEADER: " ", SSO_PROXY_SECRET: "proxy-secret" }),
    ).toBeNull();
  });

  test("reads the header in lowercase and an optional logout URL", () => {
    expect(config).toEqual({
      userHeader: "x-auth-user",
      proxySecret: "proxy-secret",
      logoutUrl: "https://auth.example.com/logout",
    });
    expect(getSsoConfig({ ...env, SSO_LOGOUT_URL: "" })?.logoutUrl).toBeNull();
  });
});

describe("getSsoUsername", () => {
  test("returns the user the proxy vouched for", () => {
    expect(
      getSsoUsername(
        headers({
          [SSO_SECRET_HEADER]: "proxy-secret",
          "X-Auth-User": " Mel ",
        }),
        config,
      ),
    ).toBe("Mel");
  });

  test("ignores the user header without the right proxy secret", () => {
    expect(
      getSsoUsername(headers({ "X-Auth-User": "Mel" }), config),
    ).toBeNull();
    expect(
      getSsoUsername(
        headers({ [SSO_SECRET_HEADER]: "proxy-secreT", "X-Auth-User": "Mel" }),
        config,
      ),
    ).toBeNull();
    expect(
      getSsoUsername(
        headers({ [SSO_SECRET_HEADER]: "proxy", "X-Auth-User": "Mel" }),
        config,
      ),
    ).toBeNull();
  });

  test("returns null for an empty user or when single sign-on is off", () => {
    expect(
      getSsoUsername(
        headers({ [SSO_SECRET_HEADER]: "proxy-secret", "X-Auth-User": "  " }),
        config,
      ),
    ).toBeNull();
    expect(
      getSsoUsername(
        headers({ [SSO_SECRET_HEADER]: "proxy-secret", "X-Auth-User": "Mel" }),
        null,
      ),
    ).toBeNull();
  });

  // The secret is hashed before comparing, so a length mismatch must still
  // end in a rejection rather than a throw from timingSafeEqual.
  test("rejects a wrong secret of a different length", () => {
    for (const secret of ["x", "proxy-secret-but-much-longer", ""]) {
      expect(
        getSsoUsername(
          headers({ [SSO_SECRET_HEADER]: secret, "X-Auth-User": "Mel" }),
          config,
        ),
      ).toBeNull();
    }
  });
});

describe("isPrefetch", () => {
  test.each([
    { "next-router-prefetch": "1" },
    { "next-router-segment-prefetch": "/_tree" },
    { Purpose: "prefetch" },
    { "Sec-Purpose": "prefetch;prerender" },
  ])("is true for %p", (values) => {
    expect(isPrefetch(headers(values))).toBe(true);
  });

  // RSC: 1 is also sent on real client navigations, which may sign on.
  test.each([{}, { accept: "text/html" }, { RSC: "1" }])(
    "is false for %p",
    (values) => {
      expect(isPrefetch(headers(values))).toBe(false);
    },
  );
});

describe("isSameSsoUser", () => {
  test("matches without case", () => {
    expect(isSameSsoUser("melany", "Melany")).toBe(true);
    expect(isSameSsoUser("MELANY", "melany")).toBe(true);
  });

  test("rejects another user or a session without one", () => {
    expect(isSameSsoUser("alice", "Bob")).toBe(false);
    expect(isSameSsoUser(undefined, "Bob")).toBe(false);
    expect(isSameSsoUser(null, "Bob")).toBe(false);
    expect(isSameSsoUser("", "Bob")).toBe(false);
  });
});

describe("safeNextPath", () => {
  const fallback = "/servers/1/dashboard";

  test.each([
    "/servers/1/dashboard",
    "/servers/2/items/abc?tab=cast",
    "/",
    // Only the path counts; an API path in the query is harmless.
    "/servers/1/history?next=/api/x",
    "/apiary",
  ])("keeps the same-origin path %p", (path) => {
    expect(safeNextPath(path, fallback)).toBe(path);
  });

  test.each([
    null,
    undefined,
    "",
    "servers/1",
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/servers/1\\..\\x",
    "/servers/1\n/x",
    "javascript:alert(1)",
    "/api",
    "/api/auth/sso?x=1",
    "/API/x",
    "/%61pi/auth/sso",
    "/%E0%A4%A",
  ])("falls back for %p", (path) => {
    expect(safeNextPath(path, fallback)).toBe(fallback);
  });
});
