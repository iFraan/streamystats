import { describe, expect, test } from "bun:test";
import {
  getSsoConfig,
  getSsoUsername,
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
});

describe("safeNextPath", () => {
  const fallback = "/servers/1/dashboard";

  test.each(["/servers/1/dashboard", "/servers/2/items/abc?tab=cast", "/"])(
    "keeps the same-origin path %p",
    (path) => {
      expect(safeNextPath(path, fallback)).toBe(path);
    },
  );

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
  ])("falls back for %p", (path) => {
    expect(safeNextPath(path, fallback)).toBe(fallback);
  });
});
