import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { fileURLToPath } from "node:url";
import {
  closeConnection,
  db,
  items,
  libraries,
  type Server,
  servers,
  sessions,
  users,
} from "@streamystats/database";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { NextRequest } from "next/server";

mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
mock.module("@/lib/db/users", () => ({ isUserAdmin: async () => true }));
mock.module("@/lib/db/server", () => ({
  getServer: async ({ serverId }: { serverId: string }) => ({ id: serverId }),
}));
const { getItemDetails } = await import("../items");
const { GET } = await import(
  "../../../app/api/servers/[serverId]/items/[itemId]/viewers/route"
);

const testUrl = process.env.STREAMYSTATS_TEST_DATABASE_URL;
const originalUrl = process.env.DATABASE_URL;

describe.skipIf(!testUrl)("item completion", () => {
  const suffix = crypto.randomUUID();
  const libraryId = `library-${suffix}`;
  const movieId = `movie-${suffix}`;
  const seriesId = `series-${suffix}`;
  const episodeIds = [1, 2].map((n) => `episode-${n}-${suffix}`);
  // Stopped for a break and resumed, so one viewing is two sessions
  const resumedId = `resumed-${suffix}`;
  const stoppedId = `stopped-${suffix}`;
  let server: Server;

  beforeAll(async () => {
    if (!testUrl || !new URL(testUrl).pathname.endsWith("_test"))
      throw new Error("Use a dedicated database ending in _test");
    await closeConnection();
    process.env.DATABASE_URL = testUrl;
    await db.execute(sql`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await migrate(db, {
      migrationsFolder: fileURLToPath(
        new URL("../../../../../packages/database/drizzle", import.meta.url),
      ),
    });
    const [created] = await db
      .insert(servers)
      .values({
        name: "Item completion",
        url: `http://item-completion.invalid/${suffix}`,
        apiKey: "fixture",
      })
      .returning();
    if (!created) throw new Error("Missing server");
    server = created;
    await db.insert(libraries).values({
      serverId: server.id,
      id: libraryId,
      name: "Media",
      type: "mixed",
    });
    await db.insert(users).values([
      { serverId: server.id, id: resumedId, name: "Resumed" },
      { serverId: server.id, id: stoppedId, name: "Stopped" },
    ]);
    await db.insert(items).values(
      [
        { id: movieId, type: "Movie" },
        { id: seriesId, type: "Series" },
        ...episodeIds.map((id) => ({ id, type: "Episode", seriesId })),
      ].map((item) => ({
        ...item,
        serverId: server.id,
        libraryId,
        name: item.id,
        isFolder: item.type === "Series",
        rawData: {},
      })),
    );
    const [firstEpisode, secondEpisode] = episodeIds;
    await db.insert(sessions).values(
      [
        { userId: resumedId, itemId: movieId, percent: 18, minutes: 22 },
        { userId: resumedId, itemId: movieId, percent: 94, minutes: 96 },
        { userId: stoppedId, itemId: movieId, percent: 30, minutes: 40 },
        { userId: resumedId, itemId: firstEpisode, percent: 50, minutes: 20 },
        { userId: resumedId, itemId: firstEpisode, percent: 100, minutes: 20 },
        { userId: resumedId, itemId: secondEpisode, percent: 40, minutes: 16 },
      ].map(({ userId, itemId, percent, minutes }, index) => ({
        id: `session-${index}-${suffix}`,
        serverId: server.id,
        userId,
        userName: userId,
        itemId,
        playDuration: minutes * 60,
        startTime: new Date(Date.UTC(2026, 0, 1, index)),
        percentComplete: percent,
        completed: percent > 90,
        isPaused: false,
        isMuted: false,
        isActive: false,
        rawData: {},
      })),
    );
  }, 30_000);

  afterAll(async () => {
    if (server) await db.delete(servers).where(eq(servers.id, server.id));
    await closeConnection();
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  });

  async function viewers(itemId: string, query = "") {
    const serverId = String(server.id);
    const response = await GET(
      new NextRequest(`http://localhost/viewers?${query}`),
      { params: Promise.resolve({ serverId, itemId }) },
    );
    expect(response.status).toBe(200);
    return response.json();
  }

  test("a resumed viewing counts once, at its furthest point", async () => {
    const details = await getItemDetails({
      serverId: server.id,
      itemId: movieId,
      userId: resumedId,
    });
    expect(details?.completionRate).toBe(94);
    // Every session still counts towards plays and watch time
    expect(details?.usersWatched).toMatchObject([
      {
        watchCount: 2,
        totalWatchTime: 118 * 60,
        completionRate: 94,
        firstWatched: "2026-01-01T00:00:00.000000Z",
        lastWatched: "2026-01-01T01:00:00.000000Z",
      },
    ]);
  });

  test("the item average weighs each viewer equally", async () => {
    const details = await getItemDetails({
      serverId: server.id,
      itemId: movieId,
    });
    expect(details?.completionRate).toBe(62);
    expect(
      details?.usersWatched.map((viewer) => [
        viewer.user.id,
        viewer.completionRate,
      ]),
    ).toEqual([
      [resumedId, 94],
      [stoppedId, 30],
    ]);
  });

  test("one finished episode does not complete a series", async () => {
    const details = await getItemDetails({
      serverId: server.id,
      itemId: seriesId,
    });
    expect(details?.completionRate).toBe(70);
    expect(details?.usersWatched).toMatchObject([
      { watchCount: 3, completionRate: 70 },
    ]);
    expect((await viewers(seriesId)).data).toMatchObject([
      { watchCount: 3, completionRate: 70 },
    ]);
  });

  test("the viewers list shows, filters and sorts by the same value", async () => {
    expect((await viewers(movieId, "completion=completed")).data).toMatchObject(
      [
        {
          user: { id: resumedId },
          watchCount: 2,
          totalWatchTime: 118 * 60,
          completionRate: 94,
          firstWatched: "2026-01-01T00:00:00.000Z",
          lastWatched: "2026-01-01T01:00:00.000Z",
        },
      ],
    );
    expect(await viewers(movieId, "completion=partial")).toMatchObject({
      data: [],
      pagination: { total: 0 },
    });
    expect(await viewers(movieId, "completion=minimal")).toMatchObject({
      data: [{ user: { id: stoppedId }, completionRate: 30 }],
      pagination: { total: 1 },
    });
    for (const [sortBy, first] of [
      ["completionRate", stoppedId],
      ["watchCount", stoppedId],
      ["totalWatchTime", stoppedId],
      ["lastWatched", resumedId],
      ["userName", resumedId],
    ]) {
      const { data } = await viewers(movieId, `sortBy=${sortBy}&sortOrder=asc`);
      expect([sortBy, data[0].user.id]).toEqual([sortBy, first]);
    }
    expect((await viewers(movieId, "search=Stop")).data).toMatchObject([
      { user: { id: stoppedId } },
    ]);
  });
});
