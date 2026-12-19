import { timingSafeEqual } from "node:crypto";

/**
 * Header the reverse proxy adds to every request it forwards. Streamystats is
 * usually also reachable on its own port, where anyone could send the user
 * header; requiring a secret only the proxy knows keeps those requests out.
 */
export const SSO_SECRET_HEADER = "x-streamystats-sso-secret";

export type SsoConfig = {
  userHeader: string;
  proxySecret: string;
  logoutUrl: string | null;
};

type Env = Record<string, string | undefined>;

/**
 * Single sign-on stays off unless both the user header and the proxy secret
 * are set, so a half-configured deployment never trusts a bare header.
 */
export function getSsoConfig(env: Env = process.env): SsoConfig | null {
  const userHeader = env.SSO_USER_HEADER?.trim().toLowerCase() ?? "";
  const proxySecret = env.SSO_PROXY_SECRET?.trim() ?? "";
  if (!userHeader || !proxySecret) return null;
  const logoutUrl = env.SSO_LOGOUT_URL?.trim() ?? "";
  return { userHeader, proxySecret, logoutUrl: logoutUrl || null };
}

function safeEqual(presented: string, expected: string): boolean {
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The Jellyfin username the proxy vouches for, or null when single sign-on is
 * off, the proxy secret is missing or wrong, or no user was sent.
 */
export function getSsoUsername(
  headers: Headers,
  config: SsoConfig | null = getSsoConfig(),
): string | null {
  if (!config) return null;
  if (!safeEqual(headers.get(SSO_SECRET_HEADER) ?? "", config.proxySecret)) {
    return null;
  }
  const username = headers.get(config.userHeader)?.trim() ?? "";
  return username || null;
}

/**
 * Where to send the user after signing in. Only same-origin paths are kept,
 * so the parameter can't turn the sign-in route into an open redirect.
 */
export function safeNextPath(
  value: string | null | undefined,
  fallback: string,
): string {
  if (!value?.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (value.includes("\\") || hasControlCharacter(value)) return fallback;
  return value;
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
