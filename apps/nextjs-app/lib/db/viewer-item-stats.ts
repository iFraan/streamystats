import "server-only";

import { db, sessions } from "@streamystats/database";
import { count, max, min, type SQL, sum } from "drizzle-orm";

/**
 * Watch stats per viewer and item, as a subquery to aggregate further.
 *
 * Resuming after a break starts a new session, so averaging sessions would
 * count one finished viewing as several partial ones. `completion` is the
 * furthest the viewer got in any session. Average it across rows, never take
 * its maximum: one finished episode doesn't complete a series.
 */
export function viewerItemStats(condition: SQL | undefined) {
  return db
    .select({
      userId: sessions.userId,
      itemId: sessions.itemId,
      plays: count(sessions.id).as("plays"),
      watchTime: sum(sessions.playDuration).as("watch_time"),
      completion: max(sessions.percentComplete).as("completion"),
      firstStart: min(sessions.startTime).as("first_start"),
      lastStart: max(sessions.startTime).as("last_start"),
    })
    .from(sessions)
    .where(condition)
    .groupBy(sessions.userId, sessions.itemId)
    .as("viewer_item_stats");
}
