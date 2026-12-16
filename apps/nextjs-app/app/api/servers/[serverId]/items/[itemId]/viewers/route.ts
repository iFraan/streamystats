import { db, items, sessions, users } from "@streamystats/database";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  like,
  type SQL,
  sql,
  sum,
} from "drizzle-orm";
import type { NextRequest } from "next/server";
import type { ItemUserStats } from "@/lib/db/items";
import { getServer } from "@/lib/db/server";
import { isUserAdmin } from "@/lib/db/users";
import { viewerItemStats } from "@/lib/db/viewer-item-stats";

export async function GET(
  request: NextRequest,
  {
    params,
  }: {
    params: Promise<{ serverId: string; itemId: string }>;
  },
) {
  const { serverId, itemId } = await params;

  const isAdmin = await isUserAdmin();
  if (!isAdmin) {
    return new Response(
      JSON.stringify({
        error: "Unauthorized - admin access required",
      }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }

  const server = await getServer({ serverId });
  if (!server) {
    return new Response(
      JSON.stringify({
        error: "Server not found",
      }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }

  const { searchParams } = request.nextUrl;
  const page = Math.max(
    1,
    Number.parseInt(searchParams.get("page") || "1", 10),
  );
  const pageSize = Math.max(
    1,
    Math.min(100, Number.parseInt(searchParams.get("pageSize") || "5", 10)),
  );
  const search = searchParams.get("search")?.trim() || "";
  const completion = searchParams.get("completion") || "all";
  const sortBy = searchParams.get("sortBy") || "lastWatched";
  const sortOrder = (searchParams.get("sortOrder") || "desc") as "asc" | "desc";

  const item = await db.query.items.findFirst({
    where: and(eq(items.id, itemId), eq(items.serverId, Number(serverId))),
  });

  if (!item) {
    return new Response(
      JSON.stringify({
        error: "Item not found",
      }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }

  if (item.serverId !== Number.parseInt(serverId, 10)) {
    return new Response(
      JSON.stringify({
        error: "Item does not belong to the specified server",
      }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );
  }

  let itemIdsToQuery: string[] = [itemId];

  // If it's a series, get all episode IDs
  if (item.type === "Series") {
    const episodes = await db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.type, "Episode"), eq(items.seriesId, itemId)));

    itemIdsToQuery = episodes.map((ep) => ep.id);

    if (itemIdsToQuery.length === 0) {
      return new Response(
        JSON.stringify({
          data: [],
          pagination: { page, pageSize, total: 0, totalPages: 0 },
        }),
        {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "private, max-age=60",
          },
        },
      );
    }
  }

  const stats = viewerItemStats(inArray(sessions.itemId, itemIdsToQuery));
  const completionRate = sql<number>`AVG(${stats.completion})`;
  const searchCondition = search ? like(users.name, `%${search}%`) : undefined;

  // Build HAVING conditions for completion filter
  let havingCondition: SQL | undefined;
  if (completion === "completed") {
    havingCondition = sql`${completionRate} >= 90`;
  } else if (completion === "partial") {
    havingCondition = sql`${completionRate} >= 50 AND ${completionRate} < 90`;
  } else if (completion === "minimal") {
    havingCondition = sql`${completionRate} < 50`;
  }

  // Build ORDER BY clause
  const orderDirection = sortOrder === "asc" ? asc : desc;
  let orderByClause: SQL | undefined;

  switch (sortBy) {
    case "userName":
      orderByClause = orderDirection(users.name);
      break;
    case "watchCount":
      orderByClause = orderDirection(sum(stats.plays));
      break;
    case "totalWatchTime":
      orderByClause = orderDirection(sum(stats.watchTime));
      break;
    case "completionRate":
      orderByClause = orderDirection(completionRate);
      break;
    default:
      orderByClause = orderDirection(sql`MAX(${stats.lastStart})`);
  }

  const offset = (page - 1) * pageSize;

  const countQueryBase = db
    .select({ count: count() })
    .from(stats)
    .innerJoin(users, eq(stats.userId, users.id))
    .where(searchCondition)
    .groupBy(stats.userId);

  const dataQueryBase = db
    .select({
      userId: stats.userId,
      userName: users.name,
      watchCount: sum(stats.plays),
      totalWatchTime: sum(stats.watchTime),
      completionRate,
      firstWatched: sql<Date>`MIN(${stats.firstStart})`,
      lastWatched: sql<Date>`MAX(${stats.lastStart})`,
    })
    .from(stats)
    .innerJoin(users, eq(stats.userId, users.id))
    .where(searchCondition)
    .groupBy(stats.userId, users.name);

  const countQuery = havingCondition
    ? countQueryBase.having(havingCondition)
    : countQueryBase;

  const dataQuery = havingCondition
    ? dataQueryBase.having(havingCondition)
    : dataQueryBase;

  const [countResult, viewersRaw] = await Promise.all([
    countQuery,
    dataQuery.orderBy(orderByClause).limit(pageSize).offset(offset),
  ]);

  const total = countResult.length;
  const totalPages = Math.ceil(total / pageSize);

  const data: ItemUserStats[] = viewersRaw.flatMap((r) => {
    if (!r.userId) return [];

    const user: ItemUserStats["user"] = {
      id: r.userId,
      name: r.userName || "Unknown User",
    } as ItemUserStats["user"];

    return [
      {
        user,
        watchCount: Number(r.watchCount) || 0,
        totalWatchTime: Number(r.totalWatchTime || 0),
        completionRate: Math.round((Number(r.completionRate) || 0) * 10) / 10,
        firstWatched: r.firstWatched
          ? new Date(r.firstWatched).toISOString()
          : null,
        lastWatched: r.lastWatched
          ? new Date(r.lastWatched).toISOString()
          : null,
      },
    ];
  });

  return new Response(
    JSON.stringify({
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
      },
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, max-age=60",
      },
    },
  );
}
