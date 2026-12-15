import type { db } from "./connection";
/** Users with fewer than this many watched items with embeddings get no profile. */
export declare const MIN_ITEMS_FOR_TASTE_PROFILE = 3;
/**
 * Soft catalog-mean subtraction factor (James-Stein style centering).
 * Removes ~80% of the shared anisotropic mean direction present in text
 * embeddings so profiles reflect distinctive user taste instead of hubs,
 * while remaining compatible with HNSW cosine indexes on raw item vectors.
 */
export declare const CATALOG_CENTERING_ALPHA = 0.8;
/** Minimum embedded catalog items required before applying catalog centering. */
export declare const MIN_CATALOG_ITEMS_FOR_CENTERING = 10;
/**
 * Base Rocchio strength for explicit hidden-recommendation negative feedback.
 * Applied in unit-vector space (`v_watched - gamma * v_hidden`) so hiding a
 * title moves both large and small profiles consistently without ever
 * inverting the user's positive watch signal.
 */
export declare const HIDDEN_FEEDBACK_BASE_STRENGTH = 0.2;
/** Maximum Rocchio pull from hidden recommendations (strictly < 1). */
export declare const HIDDEN_FEEDBACK_MAX_STRENGTH = 0.5;
export interface TasteProfileWatchedItem {
    itemId: string;
    embedding: number[];
    type: "Movie" | "Series";
    /** Seconds played across every session of the movie or the series' episodes. */
    totalPlayDuration: number;
    /** Expected runtime in ticks; for a series, the average episode runtime times the episodes watched. */
    expectedRuntime: number;
    lastWatchedMs: number;
    /** 1 for movies, distinct episodes watched for series. */
    episodeCount: number;
}
export interface TasteProfile {
    embedding: number[];
    itemCount: number;
}
export interface TasteProfileWindow {
    start?: Date;
    end?: Date;
}
export interface BatchTasteProfileResult {
    activeUsers: number;
    usersProcessed: number;
    usersSkipped: number;
    dimensions: number | null;
}
/**
 * Weighted, unit-length average of the watched items' embeddings. Items whose
 * embedding dimension differs from the first one are ignored.
 *
 * When `catalogMean` is supplied (from a server catalog of sufficient size),
 * subtracts `CATALOG_CENTERING_ALPHA * catalogMean` from each item vector to
 * cancel embedding anisotropy and catalog hub bias.
 */
export declare function buildTasteProfile({ watched, now, minItems, catalogMean, hidden, }: {
    watched: TasteProfileWatchedItem[];
    now: number;
    minItems?: number;
    catalogMean?: number[] | null;
    /** Embeddings of explicitly hidden recommendations (excluding watched titles). */
    hidden?: number[][];
}): TasteProfile | null;
/**
 * Recompute and persist the server's catalog embedding mean and all active
 * users' taste profiles inside PostgreSQL in a single pass.
 *
 * Keeping weighted vector summation inside pgvector avoids serializing and
 * transferring hundreds of 1536-float item embeddings per user over the wire.
 */
export declare function computeAndUpsertServerTasteProfiles({ database, serverId, activeSince, now, minItems, }: {
    database: Pick<typeof db, "execute">;
    serverId: number;
    activeSince: Date;
    now: number;
    minItems?: number;
}): Promise<BatchTasteProfileResult>;
/**
 * Build a user's taste profile from their watch history on one server directly
 * inside PostgreSQL. With a window, only sessions that started inside it count.
 */
export declare function computeTasteProfile({ database, serverId, userId, now, window, minItems, }: {
    database: Pick<typeof db, "execute">;
    serverId: number;
    userId: string;
    now: number;
    window?: TasteProfileWindow;
    minItems?: number;
}): Promise<TasteProfile | null>;
/**
 * Recompute and upsert a single user's stored taste profile (for example right
 * after hiding a recommendation so their vector adjusts immediately).
 */
export declare function refreshUserTasteProfile({ database, serverId, userId, now, minItems, }: {
    database: Pick<typeof db, "transaction">;
    serverId: number;
    userId: string;
    now: number;
    minItems?: number;
}): Promise<TasteProfile | null>;
//# sourceMappingURL=taste-profile.d.ts.map