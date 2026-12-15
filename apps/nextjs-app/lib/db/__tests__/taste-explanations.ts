import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { fileURLToPath } from "node:url";
import {
  closeConnection,
  computeTasteProfile,
  db,
  hiddenRecommendations,
  items,
  libraries,
  refreshUserTasteProfile,
  type Server,
  servers,
  sessions,
  userEmbeddings,
  users,
} from "@streamystats/database";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";

mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  revalidateTag: () => {},
}));
const { getBecauseYouWatched } = await import("../because-you-watched");
const { getItemAudience } = await import("../item-audience");
const { getStatisticsExclusions } = await import("../exclusions");
const { getProfileRecommendations } = await import("../recommendation-engine");

const { getSimilarStatistics, getSimilarItemsForItem } = await import(
  "../similar-statistics"
);
const { getSimilarSeriesForItem } = await import(
  "../similar-series-statistics"
);

const testUrl = process.env.STREAMYSTATS_TEST_DATABASE_URL;
const originalUrl = process.env.DATABASE_URL;

describe.skipIf(!testUrl)("taste explanations and item audience", () => {
  const suffix = crypto.randomUUID();
  const id = (name: string) => `${name}-${suffix}`;
  const openLibrary = id("open-library");
  const lockedLibrary = id("locked-library");
  let server: Server | undefined;

  const serverId = () => {
    if (!server) throw new Error("Fixture server was not created");
    return server.id;
  };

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

    [server] = await db
      .insert(servers)
      .values({
        name: "Taste fixture",
        url: `http://taste.invalid/${suffix}`,
        apiKey: "fixture",
        excludedUserIds: [id("excluded")],
      })
      .returning();
    const sid = serverId();

    await db.insert(libraries).values([
      { serverId: sid, id: openLibrary, name: "Open", type: "movies" },
      { serverId: sid, id: lockedLibrary, name: "Locked", type: "movies" },
    ]);

    await db.insert(users).values(
      [
        { name: "viewer" },
        { name: "fan" },
        { name: "stranger" },
        {
          name: "open-only",
          enableAllFolders: false,
          enabledFolders: [openLibrary],
        },
        {
          name: "locked",
          enableAllFolders: false,
          enabledFolders: [lockedLibrary],
        },
        { name: "disabled", isDisabled: true },
        { name: "excluded" },
        { name: "other-model" },
      ].map((user) => ({ serverId: sid, id: id(user.name), ...user })),
    );

    const movie = (
      name: string,
      embedding: number[],
      libraryId = openLibrary,
    ) => ({
      serverId: sid,
      id: id(name),
      libraryId,
      name,
      type: "Movie",
      isFolder: false,
      rawData: {},
      embedding,
    });
    await db.insert(items).values([
      movie("loved", [1, 0, 0]),
      movie("liked", [0, 1, 0]),
      movie("bounced", [0.9, 0.1, 0]),
      movie("locked-favorite", [1, 0, 0.2], lockedLibrary),
      movie("rec-close-to-loved", [0.95, 0.05, 0]),
      movie("rec-close-to-show", [0, 0.1, 1]),
      { ...movie("zero", [0, 0, 0]), type: "Series" },
      { ...movie("different-model", [1, 0, 0, 0]), type: "Series" },
      { ...movie("opposite", [-5, 0, 0]), type: "Series" },
      { ...movie("new-show", [1, 0, 1]), type: "Series" },
      movie("target", [0.6, 0.8, 0]),
      {
        serverId: sid,
        id: id("show"),
        libraryId: openLibrary,
        name: "show",
        type: "Series",
        isFolder: true,
        rawData: {},
        embedding: [0, 0, 1],
      },
      {
        serverId: sid,
        id: id("episode"),
        libraryId: openLibrary,
        name: "episode",
        type: "Episode",
        seriesId: id("show"),
        parentId: id("show"),
        isFolder: false,
        rawData: {},
      },
    ]);

    const session = ({
      user,
      itemId,
      seriesId,
      playDuration,
      startTime = "2026-01-10T20:00:00Z",
    }: {
      user: string;
      itemId: string;
      seriesId?: string;
      playDuration: number;
      startTime?: string;
    }) => ({
      id: id(`session-${user}-${itemId}`),
      serverId: sid,
      userId: id(user),
      userName: user,
      itemId,
      seriesId,
      playDuration,
      startTime: new Date(startTime),
      completed: true,
      isPaused: false,
      isMuted: false,
      isActive: false,
      rawData: {},
    });
    await db.insert(sessions).values([
      session({ user: "viewer", itemId: id("loved"), playDuration: 7200 }),
      session({
        user: "viewer",
        itemId: id("liked"),
        playDuration: 1500,
        startTime: "2026-06-10T20:00:00Z",
      }),
      session({ user: "viewer", itemId: id("bounced"), playDuration: 300 }),
      session({
        user: "viewer",
        itemId: id("locked-favorite"),
        playDuration: 6000,
      }),
      session({
        user: "viewer",
        itemId: id("episode"),
        seriesId: id("show"),
        playDuration: 1800,
      }),
      session({
        user: "stranger",
        itemId: id("episode"),
        seriesId: id("show"),
        playDuration: 300,
      }),
      ...["zero", "different-model", "opposite", "loved"].map((name) =>
        session({ user: "stranger", itemId: id(name), playDuration: 1200 }),
      ),
      session({ user: "fan", itemId: id("target"), playDuration: 6000 }),
    ]);

    const profile = (user: string, embedding: number[]) => ({
      serverId: sid,
      userId: id(user),
      embedding,
      itemCount: 3,
      lastCalculatedAt: new Date("2026-06-11T00:00:00Z"),
    });
    await db
      .insert(userEmbeddings)
      .values([
        profile("viewer", [1, 0, 0]),
        profile("fan", [0.6, 0.8, 0]),
        profile("stranger", [0, 0, 1]),
        profile("locked", [0.6, 0.8, 0]),
        profile("disabled", [0.6, 0.8, 0]),
        profile("excluded", [0.6, 0.8, 0]),
        profile("other-model", [0.6, 0.8, 0, 0]),
      ]);
  }, 30_000);

  afterAll(async () => {
    if (server) await db.delete(servers).where(eq(servers.id, server.id));
    await closeConnection();
    if (originalUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalUrl;
  });

  const names = (sources: { name: string }[] | undefined) =>
    (sources ?? []).map((source) => source.name);

  test("explains each recommendation with the closest watched titles", async () => {
    const result = await getBecauseYouWatched({
      serverId: serverId(),
      userId: id("viewer"),
      itemIds: [id("rec-close-to-loved"), id("rec-close-to-show")],
    });

    expect(names(result.get(id("rec-close-to-loved")))).toEqual([
      "loved",
      "locked-favorite",
      "liked",
    ]);
    // A watched episode stands in for its series.
    expect(names(result.get(id("rec-close-to-show")))[0]).toBe("show");
    for (const sources of result.values()) {
      expect(names(sources)).not.toContain("bounced");
    }
  });

  test("skips self, zero and incompatible vectors while retaining negative matches", async () => {
    const result = await getBecauseYouWatched({
      serverId: serverId(),
      userId: id("stranger"),
      itemIds: [id("zero"), id("loved"), id("rec-close-to-loved")],
    });

    expect(result.has(id("zero"))).toBe(false);
    expect(names(result.get(id("loved")))).toEqual(["opposite"]);
    expect(names(result.get(id("rec-close-to-loved")))).toEqual([
      "loved",
      "opposite",
    ]);
  });

  test("leaves out titles from libraries the viewer can't open", async () => {
    const { itemLibraryExclusion } = await getStatisticsExclusions(
      serverId(),
      id("open-only"),
    );
    const result = await getBecauseYouWatched({
      serverId: serverId(),
      userId: id("viewer"),
      itemIds: [id("rec-close-to-loved")],
      libraryExclusion: itemLibraryExclusion,
    });

    expect(names(result.get(id("rec-close-to-loved")))).toEqual([
      "loved",
      "liked",
      "show",
    ]);
  });

  test("only uses sessions inside the time window", async () => {
    const result = await getBecauseYouWatched({
      serverId: serverId(),
      userId: id("viewer"),
      itemIds: [id("rec-close-to-loved")],
      timeWindow: { start: new Date("2026-05-01T00:00:00Z") },
    });

    expect(names(result.get(id("rec-close-to-loved")))).toEqual(["liked"]);
  });

  test("profile recommendations carry their explanation", async () => {
    const [first] = await getProfileRecommendations({
      serverId: serverId(),
      userId: id("viewer"),
      targetType: "Movie",
      limit: 3,
    });

    expect(first?.item.name).toBe("rec-close-to-loved");
    expect(names(first?.basedOn)[0]).toBe("loved");
  });

  test("returns compatible series and skips watched episodes' parent series", async () => {
    const results = await getSimilarStatistics({
      serverId: serverId(),
      userId: id("stranger"),
      type: "Series",
      limit: 10,
      includeBasedOn: false,
    });
    expect(results.map((row) => row.item.name)).toEqual(["new-show"]);
    expect(results[0]?.basedOn).toEqual([]);
  });

  test("similar items return the source card without exposing its vector", async () => {
    const movies = await getSimilarItemsForItem(serverId(), id("loved"));
    const series = await getSimilarSeriesForItem(serverId(), id("show"));
    expect(names(movies[0]?.basedOn)).toEqual(["loved"]);
    expect(names(series[0]?.basedOn)).toEqual(["show"]);
    for (const result of [...movies, ...series]) {
      expect(result.item).not.toHaveProperty("embedding");
      expect(result.basedOn[0]).not.toHaveProperty("embedding");
    }
  });

  test("keeps watched and hidden titles excluded beyond 5,000 IDs", async () => {
    const sid = serverId();
    // Fill the former cap with hidden IDs before any watched IDs are considered.
    await db.execute(sql`
      WITH fixtures AS (
        INSERT INTO items (server_id, id, library_id, name, type, is_folder, raw_data)
        SELECT ${sid}, ${suffix} || n::text, ${openLibrary}, 'Hidden', 'Movie', false, '{}'
        FROM generate_series(1, 5000) n
        RETURNING id
      )
      INSERT INTO hidden_recommendations (server_id, user_id, item_id)
      SELECT ${sid}, ${id("viewer")}, id FROM fixtures
    `);
    await db.execute(sql`
      INSERT INTO hidden_recommendations (server_id, user_id, item_id)
      VALUES (${sid}, ${id("viewer")}, ${id("rec-close-to-loved")})
    `);
    const results = await getProfileRecommendations({
      serverId: sid,
      userId: id("viewer"),
      targetType: "Movie",
      limit: 20,
      includeBasedOn: false,
    });
    expect(results.map((row) => row.item.name)).toEqual(["target"]);
  }, 30_000);

  test("ranks the users who would watch an item", async () => {
    const audience = await getItemAudience({
      serverId: serverId(),
      itemId: id("target"),
    });

    // stranger's taste is orthogonal to the item, so it falls below the floor.
    expect(audience.map((member) => member.userName)).toEqual([
      "fan",
      "viewer",
    ]);
    expect(audience[0]?.hasWatched).toBe(true);
    expect(audience[0]?.similarity).toBeCloseTo(1, 5);
    expect(audience[1]?.hasWatched).toBe(false);
    expect(audience[1]?.similarity).toBeCloseTo(0.6, 5);
  });

  test("has no audience for items without an embedding", async () => {
    const audience = await getItemAudience({
      serverId: serverId(),
      itemId: id("episode"),
    });

    expect(audience).toEqual([]);
  });

  test("applies freshness boost to recent additions and computes time-window profiles in DB", async () => {
    const sid = serverId();
    const oldDate = new Date("2025-01-01T00:00:00Z");
    await db.insert(items).values([
      {
        serverId: sid,
        id: id("old-strong"),
        libraryId: openLibrary,
        name: "old-strong",
        type: "Movie",
        isFolder: false,
        rawData: {},
        embedding: [0.92, 0.39, 0],
        createdAt: oldDate,
      },
      {
        serverId: sid,
        id: id("fresh-boosted"),
        libraryId: openLibrary,
        name: "fresh-boosted",
        type: "Movie",
        isFolder: false,
        rawData: {},
        embedding: [0.89, 0.45, 0],
        createdAt: new Date(),
      },
    ]);

    const results = await getProfileRecommendations({
      serverId: sid,
      userId: id("viewer"),
      targetType: "Movie",
      limit: 5,
      includeBasedOn: false,
    });
    const namesOrder = results.map((row) => row.item.name);
    expect(namesOrder.indexOf("fresh-boosted")).toBeGreaterThanOrEqual(0);
    expect(namesOrder.indexOf("old-strong")).toBeGreaterThanOrEqual(0);
    expect(namesOrder.indexOf("fresh-boosted")).toBeLessThan(
      namesOrder.indexOf("old-strong"),
    );

    await db.insert(items).values({
      serverId: sid,
      id: id("windowed-hit"),
      libraryId: openLibrary,
      name: "windowed-hit",
      type: "Movie",
      isFolder: false,
      rawData: {},
      runtimeTicks: 3600 * 10_000_000,
      embedding: [0, 1, 0],
      createdAt: oldDate,
    });
    await db.insert(sessions).values({
      id: id("session-viewer-windowed-hit"),
      serverId: sid,
      userId: id("viewer"),
      userName: "viewer",
      itemId: id("windowed-hit"),
      playDuration: 3600,
      startTime: new Date("2026-06-15T20:00:00Z"),
      endTime: new Date("2026-06-15T21:00:00Z"),
      completed: true,
      isPaused: false,
      isMuted: false,
      isActive: false,
      rawData: {},
    });

    const windowed = await computeTasteProfile({
      database: db,
      serverId: sid,
      userId: id("viewer"),
      now: Date.parse("2026-06-16T00:00:00Z"),
      window: { start: new Date("2026-06-12T00:00:00Z") },
      minItems: 1,
    });
    expect(windowed).not.toBeNull();
    expect(windowed?.itemCount).toBe(1);
    // Only "windowed-hit" ([0, 1, 0]) was watched in the window, while
    // "rec-close-to-loved" ([0.95, 0.05, 0]) hidden earlier nudges X negative.
    expect(windowed?.embedding[1] ?? 0).toBeGreaterThan(0.95);
    expect(windowed?.embedding[0] ?? 0).toBeLessThan(0);
  });

  test("shifts a user's stored taste profile away from hidden recommendations", async () => {
    const sid = serverId();
    const userId = id("hide-feedback-user");
    const now = Date.parse("2026-06-20T00:00:00Z");

    await db.insert(users).values({
      serverId: sid,
      id: userId,
      name: "hide-feedback-user",
    });

    const watchedA = id("hf-watched-a");
    const watchedB = id("hf-watched-b");
    const watchedC = id("hf-watched-c");
    const hiddenRomcom = id("hf-hidden-romcom");
    const similarRomcom = id("hf-similar-romcom");

    await db.insert(items).values([
      {
        serverId: sid,
        id: watchedA,
        libraryId: openLibrary,
        name: "hf-watched-a",
        type: "Movie",
        isFolder: false,
        rawData: {},
        runtimeTicks: 3600 * 10_000_000,
        embedding: [1, 0.2, 0],
      },
      {
        serverId: sid,
        id: watchedB,
        libraryId: openLibrary,
        name: "hf-watched-b",
        type: "Movie",
        isFolder: false,
        rawData: {},
        runtimeTicks: 3600 * 10_000_000,
        embedding: [0.9, 0.4, 0],
      },
      {
        serverId: sid,
        id: watchedC,
        libraryId: openLibrary,
        name: "hf-watched-c",
        type: "Movie",
        isFolder: false,
        rawData: {},
        runtimeTicks: 3600 * 10_000_000,
        embedding: [0.8, 0.6, 0],
      },
      {
        serverId: sid,
        id: hiddenRomcom,
        libraryId: openLibrary,
        name: "hf-hidden-romcom",
        type: "Movie",
        isFolder: false,
        rawData: {},
        runtimeTicks: 3600 * 10_000_000,
        embedding: [0, 1, 0],
      },
      {
        serverId: sid,
        id: similarRomcom,
        libraryId: openLibrary,
        name: "hf-similar-romcom",
        type: "Movie",
        isFolder: false,
        rawData: {},
        runtimeTicks: 3600 * 10_000_000,
        embedding: [0.1, 0.99, 0],
      },
    ]);

    await db.insert(sessions).values(
      [watchedA, watchedB, watchedC].map((itemId) => ({
        id: id(`session-hf-${itemId}`),
        serverId: sid,
        userId,
        userName: "hide-feedback-user",
        itemId,
        playDuration: 3600,
        startTime: new Date("2026-06-18T20:00:00Z"),
        endTime: new Date("2026-06-18T21:00:00Z"),
        completed: true,
        isPaused: false,
        isMuted: false,
        isActive: false,
        rawData: {},
      })),
    );

    const before = await refreshUserTasteProfile({
      database: db,
      serverId: sid,
      userId,
      now,
    });
    expect(before).not.toBeNull();

    // Hide the rom-com (and also duplicate + an already-watched item to confirm
    // deduplication and watched-overrides-hidden semantics).
    await db.insert(hiddenRecommendations).values([
      { serverId: sid, userId, itemId: hiddenRomcom },
      { serverId: sid, userId, itemId: hiddenRomcom },
      { serverId: sid, userId, itemId: watchedA },
    ]);

    const after = await refreshUserTasteProfile({
      database: db,
      serverId: sid,
      userId,
      now,
    });
    expect(after).not.toBeNull();
    expect(after?.itemCount).toBe(3);
    // The Y (rom-com) component drops significantly after hiding hiddenRomcom.
    expect(after?.embedding[1] ?? 0).toBeLessThan(
      (before?.embedding[1] ?? 0) - 0.15,
    );

    const [stored] = await db
      .select({ embedding: userEmbeddings.embedding })
      .from(userEmbeddings)
      .where(
        and(
          eq(userEmbeddings.serverId, sid),
          eq(userEmbeddings.userId, userId),
        ),
      )
      .limit(1);
    expect(stored?.embedding[1] ?? 0).toBeCloseTo(after?.embedding[1] ?? 0, 5);
  });
});
