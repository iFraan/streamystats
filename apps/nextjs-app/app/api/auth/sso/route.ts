import { getMergedUserTarget } from "@streamystats/database";
import { type NextRequest, NextResponse } from "next/server";
import { getServers, getServerWithSecrets } from "@/lib/db/server";
import { parseDeviceName } from "@/lib/device";
import { shouldUseSecureCookies } from "@/lib/secure-cookies";
import { getSession } from "@/lib/session";
import { authenticateAsUser } from "@/lib/sso";
import {
  getSsoUsername,
  isSameSsoUser,
  MAX_SSO_ATTEMPTS,
  SSO_ATTEMPT_COOKIE,
  safeNextPath,
} from "@/lib/sso-config";
import { startSession } from "@/lib/start-session";
import { basePath } from "@/lib/utils";

// A relative Location: in a route handler, request.url is the address Next.js
// listens on (http://0.0.0.0:3000 in Docker), not the one the browser used.
const redirectTo = (path: string) =>
  new NextResponse(null, {
    status: 307,
    headers: { Location: `${basePath}${path}` },
  });

/**
 * Signs in the user the reverse proxy authenticated (see lib/sso-config.ts).
 * The proxy middleware sends browsers here when they have no valid session.
 *
 * It takes two hops. The first counts the attempt in a cookie and comes back
 * with probe=1; the second only signs in if that cookie arrived. A browser
 * that doesn't keep cookies, or a session that keeps getting rejected, then
 * ends on the password form instead of minting a Jellyfin device per redirect.
 */
export async function GET(request: NextRequest) {
  const username = getSsoUsername(request.headers);
  if (!username) {
    return new NextResponse(null, { status: 404 });
  }

  const params = request.nextUrl.searchParams;
  const servers = await getServers();
  const requestedId = Number.parseInt(params.get("serverId") ?? "", 10);
  const target =
    servers.find((server) => Number(server.id) === requestedId) ?? servers[0];
  if (!target) {
    return redirectTo("/setup");
  }
  const serverId = Number(target.id);
  const next = safeNextPath(
    params.get("next"),
    `/servers/${serverId}/dashboard`,
  );
  // Back to the password form, which skips single sign-on when it sees this
  // flag, so a failure can't bounce the browser between the two forever.
  const failed = (reason: string) => {
    console.warn(`Single sign-on failed for "${username}": ${reason}`);
    return redirectTo(`/servers/${serverId}/login?sso=failed`);
  };

  // Another tab, or the login page, may send a browser that is already
  // signed in as this user. Signing in again would only add a device.
  const session = await getSession();
  if (
    session?.serverId === serverId &&
    isSameSsoUser(session.ssoUser, username) &&
    request.cookies.has("streamystats-token")
  ) {
    return redirectTo(next);
  }

  const attempts =
    Number.parseInt(request.cookies.get(SSO_ATTEMPT_COOKIE)?.value ?? "", 10) ||
    0;
  if (params.get("probe") !== "1") {
    if (attempts >= MAX_SSO_ATTEMPTS) {
      return failed(`gave up after ${attempts} attempts`);
    }
    const probe = new URLSearchParams({
      serverId: String(serverId),
      next,
      probe: "1",
    });
    const response = redirectTo(`/api/auth/sso?${probe}`);
    response.cookies.set(SSO_ATTEMPT_COOKIE, String(attempts + 1), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 120,
      secure: await shouldUseSecureCookies(),
    });
    return response;
  }
  if (attempts === 0) {
    return failed("the browser didn't keep the sign-on cookie");
  }

  const server = await getServerWithSecrets({ serverId });
  if (!server) {
    return failed("server not found");
  }

  const userAgent = request.headers.get("user-agent");
  try {
    const result = await authenticateAsUser({
      server,
      username,
      device: {
        id: crypto.randomUUID(),
        name: userAgent ? parseDeviceName(userAgent) : "Streamystats Web",
      },
      refuse: async (userId) =>
        (await getMergedUserTarget({ serverId, userId }))
          ? "this account was permanently merged into another one"
          : null,
    });
    if (!result.ok) {
      return failed(result.error);
    }
    const refused = await startSession(serverId, result.auth);
    if (refused) {
      return failed(refused.error);
    }
  } catch (error) {
    console.error("Single sign-on could not reach Jellyfin", error);
    return redirectTo(`/servers/${serverId}/login?sso=failed`);
  }

  return redirectTo(next);
}
