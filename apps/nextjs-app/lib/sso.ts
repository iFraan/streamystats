import "server-only";
import { z } from "zod";
import {
  type JellyfinDevice,
  jellyfinClientHeaders,
  jellyfinHeaders,
} from "./jellyfin-auth";
import { getInternalUrl } from "./server-url";
import type { JellyfinAuthenticationResult } from "./start-session";

const JellyfinUsers = z.array(
  z.object({
    Id: z.string(),
    Name: z.string(),
    Policy: z.object({ IsDisabled: z.boolean().optional() }).optional(),
  }),
);

const QuickConnectStart = z.object({ Code: z.string(), Secret: z.string() });

const AuthenticationResult = z.object({
  AccessToken: z.string().min(1),
  User: z.object({
    Id: z.string(),
    Name: z.string(),
    Policy: z.object({ IsAdministrator: z.boolean() }),
  }),
});

type SsoServer = {
  apiKey: string;
  url: string;
  internalUrl?: string | null;
};

export type SsoLoginResult =
  | { ok: true; auth: JellyfinAuthenticationResult }
  | { ok: false; error: string };

const TIMEOUT_MS = 10_000;

/**
 * Gets a real Jellyfin access token for a user the reverse proxy already
 * authenticated, without their password. Streamystats starts a Quick Connect
 * request and approves it itself with the server's API key, which Jellyfin
 * allows for any user. The token is then the same kind a Quick Connect login
 * gets, so the rest of the app can't tell the two apart.
 */
export async function authenticateAsUser({
  server,
  username,
  device,
  refuse,
}: {
  server: SsoServer;
  username: string;
  device: JellyfinDevice;
  /**
   * Checked once the Jellyfin user is known, before Quick Connect creates a
   * device for them. Returns why they can't sign in, or null.
   */
  refuse?: (userId: string) => Promise<string | null>;
}): Promise<SsoLoginResult> {
  const base = getInternalUrl(server).replace(/\/+$/, "");

  const usersResponse = await fetch(`${base}/Users?isDisabled=false`, {
    headers: jellyfinHeaders(server.apiKey),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!usersResponse.ok) {
    return {
      ok: false,
      error: `Jellyfin returned ${usersResponse.status} listing users`,
    };
  }
  const users = JellyfinUsers.safeParse(await usersResponse.json());
  if (!users.success) {
    return { ok: false, error: "Unexpected user list from Jellyfin" };
  }
  // Jellyfin compares usernames without case, so a match is never ambiguous
  // there; refusing several matches guards against relying on that.
  const wanted = username.toLowerCase();
  const matches = users.data.filter(
    (user) =>
      user.Name.toLowerCase() === wanted && user.Policy?.IsDisabled !== true,
  );
  const [user] = matches;
  if (!user || matches.length > 1) {
    return {
      ok: false,
      error: `No single enabled Jellyfin user named "${username}"`,
    };
  }
  const refusal = await refuse?.(user.Id);
  if (refusal) {
    return { ok: false, error: refusal };
  }

  const initiate = await fetch(`${base}/QuickConnect/Initiate`, {
    method: "POST",
    headers: jellyfinClientHeaders(device),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!initiate.ok) {
    return {
      ok: false,
      error:
        initiate.status === 401
          ? "Quick Connect is not enabled on the Jellyfin server"
          : `Jellyfin returned ${initiate.status} starting Quick Connect`,
    };
  }
  const request = QuickConnectStart.safeParse(await initiate.json());
  if (!request.success) {
    return { ok: false, error: "Unexpected Quick Connect response" };
  }

  const authorizeUrl = new URL(`${base}/QuickConnect/Authorize`);
  authorizeUrl.searchParams.set("code", request.data.Code);
  authorizeUrl.searchParams.set("userId", user.Id);
  const authorize = await fetch(authorizeUrl, {
    method: "POST",
    headers: jellyfinHeaders(server.apiKey),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!authorize.ok || (await authorize.json()) !== true) {
    return {
      ok: false,
      error: `Jellyfin refused to approve Quick Connect (${authorize.status})`,
    };
  }

  const authenticate = await fetch(
    `${base}/Users/AuthenticateWithQuickConnect`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Secret: request.data.Secret }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!authenticate.ok) {
    return {
      ok: false,
      error: `Jellyfin returned ${authenticate.status} for Quick Connect`,
    };
  }
  const auth = AuthenticationResult.safeParse(await authenticate.json());
  if (!auth.success) {
    return { ok: false, error: "Unexpected authentication result" };
  }
  if (auth.data.User.Id !== user.Id) {
    return { ok: false, error: "Quick Connect signed in a different user" };
  }
  return { ok: true, auth: auth.data };
}
