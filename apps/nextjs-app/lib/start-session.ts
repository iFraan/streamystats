import "server-only";
import { getMergedUserTarget } from "@streamystats/database";

import { cookies, headers } from "next/headers";
import { shouldUseSecureCookies } from "@/lib/secure-cookies";
import { createSession } from "./session";
import { getSsoUsername } from "./sso-config";

export type JellyfinAuthenticationResult = {
  AccessToken: string;
  User: { Id: string; Name: string; Policy: { IsAdministrator: boolean } };
};

/**
 * Signs the browser in with a Jellyfin authentication result. It lives outside
 * the "use server" modules on purpose: an export there becomes a callable
 * server action, and this must only run after Jellyfin vouched for the user.
 */
export const startSession = async (
  serverId: number,
  data: JellyfinAuthenticationResult,
): Promise<{ error: string } | undefined> => {
  const accessToken = data.AccessToken;
  const user = data.User;
  if (await getMergedUserTarget({ serverId, userId: user.Id })) {
    return {
      error:
        "This Streamystats account was permanently merged. Sign in with the destination account.",
    };
  }
  const isAdmin = user.Policy.IsAdministrator;

  const secure = await shouldUseSecureCookies();
  const maxAge = 30 * 24 * 60 * 60;

  // Remember who the proxy vouched for, also on a password sign-in: that is
  // the fallback when sign-on fails, and it mustn't loop back to sign-on.
  const ssoUser = getSsoUsername(await headers()) ?? undefined;

  // Create signed session (tamper-proof)
  await createSession({
    id: user.Id,
    name: user.Name,
    serverId,
    isAdmin,
    ssoUser,
  });

  // Store Jellyfin access token separately for API calls
  const c = await cookies();
  c.set("streamystats-token", accessToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge,
    secure,
  });
};
