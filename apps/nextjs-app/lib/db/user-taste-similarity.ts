"use server";

import "server-only";

import { db } from "@streamystats/database";
import {
  userEmbeddings,
  users as usersTable,
} from "@streamystats/database/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  buildUserTasteSimilarityFromPairs,
  type UserTasteSimilarityResult,
} from "@/lib/user-taste-similarity";

export async function getUserTasteSimilarity({
  serverId,
}: {
  serverId: number;
}): Promise<UserTasteSimilarityResult> {
  const [users, pairRows] = await Promise.all([
    db
      .select({
        userId: usersTable.id,
        userName: usersTable.name,
        itemCount: userEmbeddings.itemCount,
        lastCalculatedAt: userEmbeddings.lastCalculatedAt,
      })
      .from(userEmbeddings)
      .innerJoin(
        usersTable,
        and(
          eq(usersTable.id, userEmbeddings.userId),
          eq(usersTable.serverId, userEmbeddings.serverId),
        ),
      )
      .where(eq(userEmbeddings.serverId, serverId))
      .orderBy(asc(usersTable.name)),
    db.execute<{
      left_user_id: string;
      right_user_id: string;
      similarity: number;
    }>(sql`
      WITH valid_profiles AS MATERIALIZED (
        SELECT
          ue.user_id,
          ue.embedding,
          vector_dims(ue.embedding)::int AS dims
        FROM user_embeddings ue
        JOIN users u
          ON u.id = ue.user_id
          AND u.server_id = ue.server_id
        WHERE ue.server_id = ${serverId}
          AND vector_norm(ue.embedding) > 0
      )
      SELECT
        u1.user_id AS left_user_id,
        u2.user_id AS right_user_id,
        (1.0 - (u1.embedding <=> u2.embedding))::float8 AS similarity
      FROM valid_profiles u1
      JOIN valid_profiles u2
        ON u1.user_id < u2.user_id
        AND u1.dims = u2.dims
    `),
  ]);

  const pairScores = new Map<string, number>();
  for (const row of pairRows) {
    pairScores.set(
      `${row.left_user_id}\0${row.right_user_id}`,
      Number(row.similarity),
    );
  }

  return buildUserTasteSimilarityFromPairs({ users, pairScores });
}
