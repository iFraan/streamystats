-- Keep the one-time generated column rewrite single-worker so large libraries
-- running in Docker's default 64MB /dev/shm do not exhaust shared memory.
SET LOCAL max_parallel_maintenance_workers = 0;--> statement-breakpoint
CREATE TABLE "server_embedding_stats" (
	"server_id" integer PRIMARY KEY NOT NULL,
	"catalog_mean" vector NOT NULL,
	"item_count" integer DEFAULT 0 NOT NULL,
	"dimensions" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "embedding_bits" "varbit" GENERATED ALWAYS AS (CASE WHEN embedding IS NOT NULL AND vector_norm(embedding) > 0 THEN binary_quantize(embedding) END) STORED;--> statement-breakpoint
ALTER TABLE "server_embedding_stats" ADD CONSTRAINT "server_embedding_stats_server_id_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hidden_recommendations_server_user_item_idx" ON "hidden_recommendations" USING btree ("server_id","user_id","item_id");--> statement-breakpoint
CREATE INDEX "items_active_embedded_created_idx" ON "items" USING btree ("server_id","type","created_at" DESC NULLS LAST) WHERE "items"."deleted_at" IS NULL AND "items"."embedding" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sessions_server_user_item_idx" ON "sessions" USING btree ("server_id","user_id","item_id") WHERE "sessions"."item_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sessions_server_user_series_idx" ON "sessions" USING btree ("server_id","user_id","series_id") WHERE "sessions"."series_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_taste_profile_idx" ON "sessions" USING btree ("server_id","user_id","start_time") INCLUDE ("item_id","series_id","play_duration","runtime_ticks","end_time") WHERE "sessions"."play_duration" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "items_active_embedded_bits_idx" ON "items" USING btree ("server_id","id") INCLUDE ("type","library_id","embedding_bits") WHERE "items"."deleted_at" IS NULL AND "items"."embedding_bits" IS NOT NULL;--> statement-breakpoint
-- Clear derived taste profiles so startup backfill rebuilds them with
-- catalog-debiased, bounce-decayed weights.
DELETE FROM "user_embeddings";
