import { type NextRequest, NextResponse } from "next/server";
import { getServers, getServerWithSecrets } from "@/lib/db/server";
import { parseDeviceName } from "@/lib/device";
import { authenticateAsUser } from "@/lib/sso";
import { getSsoUsername, safeNextPath } from "@/lib/sso-config";
import { startSession } from "@/lib/start-session";
import { basePath } from "@/lib/utils";

/**
 * Signs in the user the reverse proxy authenticated (see lib/sso-config.ts).
 * The proxy middleware sends browsers here when they have no valid session.
 */
export async function GET(request: NextRequest) {
  const username = getSsoUsername(request.headers);
  if (!username) {
    return new NextResponse(null, { status: 404 });
  }

  const servers = await getServers();
  const requestedId = Number.parseInt(
    request.nextUrl.searchParams.get("serverId") ?? "",
    10,
  );
  const target =
    servers.find((server) => Number(server.id) === requestedId) ?? servers[0];
  if (!target) {
    return NextResponse.redirect(new URL(`${basePath}/setup`, request.url));
  }

  // Back to the password form, which skips single sign-on when it sees this
  // flag, so a failure can't bounce the browser between the two forever.
  const loginUrl = new URL(
    `${basePath}/servers/${target.id}/login?sso=failed`,
    request.url,
  );
  const server = await getServerWithSecrets({ serverId: target.id });
  if (!server) {
    return NextResponse.redirect(loginUrl);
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
    });
    if (!result.ok) {
      console.warn(`Single sign-on failed for "${username}": ${result.error}`);
      return NextResponse.redirect(loginUrl);
    }
    const refused = await startSession(server.id, result.auth);
    if (refused) {
      console.warn(
        `Single sign-on refused for "${username}": ${refused.error}`,
      );
      return NextResponse.redirect(loginUrl);
    }
  } catch (error) {
    console.error("Single sign-on could not reach Jellyfin", error);
    return NextResponse.redirect(loginUrl);
  }

  const next = safeNextPath(
    request.nextUrl.searchParams.get("next"),
    `/servers/${target.id}/dashboard`,
  );
  return NextResponse.redirect(new URL(`${basePath}${next}`, request.url));
}
