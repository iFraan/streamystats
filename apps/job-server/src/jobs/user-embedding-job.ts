import {
  computeAndUpsertServerTasteProfiles,
  db,
  servers,
} from "@streamystats/database";
import { eq, sql } from "drizzle-orm";
import type { PgBossJob } from "../types/job-status";

export const USER_EMBEDDING_JOB_NAME = "calculate-user-embeddings";

/** Users inactive longer than this many days are skipped. */
const ACTIVE_DAYS_THRESHOLD = 90;

// Track if user embedding HNSW index has been ensured this session (per dimension)
const userIndexEnsuredForDimension = new Set<number>();

interface CalculateUserEmbeddingsJobData {
  serverId: number;
}

/**
 * Ensure an HNSW index exists on user_embeddings.embedding for the given
 * dimension, mirroring `ensureEmbeddingIndex` in embedding-jobs.ts.
 */
async function ensureUserEmbeddingIndex(dimensions: number): Promise<void> {
  if (userIndexEnsuredForDimension.has(dimensions)) return;

  // pgvector HNSW upper bound
  if (dimensions > 2000) {
    console.info(
      `[user-embeddings-index] dimensions=${dimensions} action=skip reason=exceedsMaxDimensions`,
    );
    await db.execute(sql`DROP INDEX IF EXISTS user_embeddings_embedding_idx`);
    userIndexEnsuredForDimension.add(dimensions);
    return;
  }

  try {
    const existing = await db.execute<{
      indexdef: string;
      indisvalid: boolean;
    }>(sql`
      SELECT pg_get_indexdef(indexrelid) AS indexdef, indisvalid
      FROM pg_index
      WHERE indrelid = 'user_embeddings'::regclass
        AND indexrelid = to_regclass('user_embeddings_embedding_idx')
    `);

    if (existing.length > 0) {
      const { indexdef: def, indisvalid } = existing[0];
      const m = def.match(/vector\((\d+)\)/);
      if (
        indisvalid &&
        m &&
        Number.parseInt(m[1], 10) === dimensions &&
        def.includes("vector_dims")
      ) {
        userIndexEnsuredForDimension.add(dimensions);
        return;
      }
      console.info(
        `[user-embeddings-index] dimensions=${dimensions} action=dropExisting reason=incompatibleIndex`,
      );
      await db.execute(sql`DROP INDEX IF EXISTS user_embeddings_embedding_idx`);
    }

    console.info(
      `[user-embeddings-index] dimensions=${dimensions} action=create method=hnsw`,
    );
    // Servers share this table. Only cast profiles that fit the indexed model size.
    const size = sql.raw(String(dimensions));
    await db.execute(sql`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS user_embeddings_embedding_idx
      ON user_embeddings
      USING hnsw ((embedding::vector(${size})) vector_cosine_ops)
      WHERE vector_dims(embedding) = ${size}
    `);
    userIndexEnsuredForDimension.add(dimensions);
  } catch (error) {
    console.warn("[user-embeddings-index] Could not create index:", error);
  }
}

export async function calculateUserEmbeddingsJob(
  job: PgBossJob<CalculateUserEmbeddingsJobData>,
) {
  const { serverId } = job.data;
  const startTime = Date.now();

  console.log(`[user-embeddings] action=start serverId=${serverId}`);

  try {
    const server = await db
      .select({
        embeddingDimensions: servers.embeddingDimensions,
      })
      .from(servers)
      .where(eq(servers.id, serverId))
      .limit(1);

    const configuredDimensions = server[0]?.embeddingDimensions ?? 1536;

    // Ensure HNSW index for user embeddings before opening the transaction
    // because CREATE INDEX CONCURRENTLY cannot run inside a transaction block.
    await ensureUserEmbeddingIndex(configuredDimensions);

    const now = Date.now();
    const cutoff = new Date(now - ACTIVE_DAYS_THRESHOLD * 24 * 60 * 60 * 1000);

    const result = await db.transaction(async (transaction) => {
      // Share-lock against user merges so retired accounts cannot be written.
      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock_shared(582, ${serverId})`,
      );

      return computeAndUpsertServerTasteProfiles({
        database: transaction,
        serverId,
        activeSince: cutoff,
        now,
      });
    });

    if (
      result.dimensions !== null &&
      result.dimensions !== configuredDimensions
    ) {
      await ensureUserEmbeddingIndex(result.dimensions);
    }

    const duration = Date.now() - startTime;
    console.log(
      `[user-embeddings] action=complete serverId=${serverId} activeUsers=${result.activeUsers} processed=${result.usersProcessed} skipped=${result.usersSkipped} durationMs=${duration}`,
    );

    return {
      usersProcessed: result.usersProcessed,
      usersSkipped: result.usersSkipped,
    };
  } catch (error) {
    console.error(`[user-embeddings] action=error serverId=${serverId}`, error);
    throw error;
  }
}
