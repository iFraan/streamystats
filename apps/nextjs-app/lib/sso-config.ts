import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Header the reverse proxy adds to every request it forwards. Streamystats is
 * usually also reachable on its own port, where anyone could send the user
 * header; requiring a secret only the proxy knows keeps those requests out.
 */
export const SSO_SECRET_HEADER = "x-streamystats-sso-secret";

/**
 * Counts sign-on attempts that didn't end in a working session. The sign-on
 * route gives up after a few, so a session that never sticks (cookies blocked,
 * a token Jellyfin keeps rejecting) can't loop and mint a device every time.
 */
export const SSO_ATTEMPT_COOKIE = "streamystats-sso-attempt";
export const MAX_SSO_ATTEMPTS = 3;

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

// Hashing first gives both sides the same length, so the comparison doesn't
// return early on a length mismatch and reveal how long the secret is.
function safeEqual(presented: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(presented), digest(expected));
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

/** Jellyfin compares usernames without case, so the proxy's can differ in case. */
export function isSameSsoUser(
  sessionUser: string | null | undefined,
  proxyUser: string,
): boolean {
  return (
    typeof sessionUser === "string" &&
    sessionUser.toLowerCase() === proxyUser.toLowerCase()
  );
}

/**
 * Next.js prefetches every link on a page. Those must never sign on: a page
 * full of links would start one Quick Connect login per link, all at once.
 */
export function isPrefetch(headers: Headers): boolean {
  if (headers.has("next-router-prefetch")) return true;
  if (headers.has("next-router-segment-prefetch")) return true;
  const purpose = `${headers.get("purpose") ?? ""} ${headers.get("sec-purpose") ?? ""}`;
  return purpose.toLowerCase().includes("prefetch");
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
  // Pages only: an API route here could chain sign-on into another sign-on.
  // Decoded, so "/%61pi/" doesn't slip past.
  let path: string;
  try {
    path = decodeURIComponent(value.split(/[?#]/, 1)[0] ?? "").toLowerCase();
  } catch {
    return fallback;
  }
  if (path === "/api" || path.startsWith("/api/")) return fallback;
  return value;
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
