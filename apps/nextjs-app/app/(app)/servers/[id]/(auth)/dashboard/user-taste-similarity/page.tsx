import {
  Grid3x3,
  HeartHandshake,
  type LucideIcon,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Container } from "@/components/Container";
import { FormattedDate } from "@/components/FormattedDate";
import { PageTitle } from "@/components/PageTitle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getServer } from "@/lib/db/server";
import { getTasteUniverse } from "@/lib/db/taste-universe";
import { getUserTasteSimilarity } from "@/lib/db/user-taste-similarity";
import { isUserAdmin } from "@/lib/db/users";
import type {
  UserTasteSimilarityCell,
  UserTasteSimilarityPair,
} from "@/lib/user-taste-similarity";
import { TasteUniverseMap } from "./TasteUniverseMap";

function formatSimilarity(similarity: number | null): string {
  if (similarity === null) {
    return "N/A";
  }

  return `${Math.round(similarity * 100)}%`;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * One-hue sequential scale so the matrix reads as a true heatmap: only the
 * intensity changes with similarity, matching the "darker is stronger" legend.
 */
function getSimilarityFill(similarity: number): string {
  return `hsla(217, 91%, 60%, ${(0.06 + clampUnit(similarity) * 0.8).toFixed(3)})`;
}

function hueDotColor(hue: number | undefined): string | undefined {
  return hue === undefined ? undefined : `hsl(${Math.round(hue)}, 72%, 62%)`;
}

function HueDot({ hue }: { hue: number | undefined }) {
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full bg-muted-foreground/40"
      style={{ backgroundColor: hueDotColor(hue) }}
    />
  );
}

function SimilarityCell({
  cell,
  isSelf,
}: {
  cell: UserTasteSimilarityCell;
  isSelf: boolean;
}) {
  if (isSelf || cell.similarity === null) {
    return (
      <div className="flex h-11 min-w-16 items-center justify-center rounded-md border border-dashed border-white/10 text-xs text-muted-foreground/60">
        {isSelf ? "—" : "N/A"}
      </div>
    );
  }

  return (
    <div
      className="flex h-11 min-w-16 items-center justify-center rounded-md border border-white/5 text-xs font-semibold tabular-nums text-white"
      style={{ backgroundColor: getSimilarityFill(cell.similarity) }}
    >
      {formatSimilarity(cell.similarity)}
    </div>
  );
}

function TopPairRow({
  pair,
  rank,
  hueByUserId,
}: {
  pair: UserTasteSimilarityPair;
  rank: number;
  hueByUserId: ReadonlyMap<string, number>;
}) {
  return (
    <div className="rounded-md border border-white/10 bg-background/50 px-3 py-2">
      <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-2.5">
        <span className="text-xs tabular-nums text-muted-foreground">
          {rank}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5 text-sm font-medium">
          <span className="flex min-w-0 items-center gap-1.5">
            <HueDot hue={hueByUserId.get(pair.leftUserId)} />
            <span className="truncate">{pair.leftUserName}</span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <HueDot hue={hueByUserId.get(pair.rightUserId)} />
            <span className="truncate">{pair.rightUserName}</span>
          </span>
        </div>
        <span className="font-mono text-sm font-semibold tabular-nums">
          {formatSimilarity(pair.similarity)}
        </span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5">
        <div
          className="h-full rounded-full bg-blue-500"
          style={{ width: `${Math.round(clampUnit(pair.similarity) * 100)}%` }}
        />
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  hint,
  children,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <Card className="gap-3 py-5">
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-5">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
        <div className="rounded-md bg-blue-500/10 p-1.5 text-blue-400">
          <Icon className="h-4 w-4" />
        </div>
      </CardHeader>
      <CardContent className="px-5">
        {children}
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

export default async function UserTasteSimilarityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [server, isAdmin] = await Promise.all([
    getServer({ serverId: id }),
    isUserAdmin(),
  ]);

  if (!server) {
    redirect("/not-found");
  }

  if (!isAdmin) {
    redirect(`/servers/${id}/dashboard`);
  }

  const [data, universe] = await Promise.all([
    getUserTasteSimilarity({ serverId: server.id }),
    getTasteUniverse({ serverId: server.id }),
  ]);
  const topPairs = data.pairs.slice(0, 10);
  const strongestPair = data.pairs[0];
  // Reuse the map's hue per user so the matrix and pair list point back to it.
  const hueByUserId = new Map(
    universe.nodes.map((node) => [node.userId, node.hue]),
  );

  return (
    <Container>
      <PageTitle
        title="User Taste Similarity"
        subtitle="Admin-only comparison of user taste embeddings."
      />

      {data.users.length < 2 ? (
        <Alert>
          <Sparkles />
          <AlertTitle>Not enough user taste profiles</AlertTitle>
          <AlertDescription>
            Generate user embeddings for at least two users before comparing
            taste similarity.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 md:grid-cols-3">
            <StatCard
              icon={Users}
              label="Profiles"
              hint="Users with taste embeddings"
            >
              <p className="text-3xl font-bold tabular-nums">
                {data.users.length}
              </p>
            </StatCard>
            <StatCard
              icon={Grid3x3}
              label="Compared Pairs"
              hint="Unique user combinations"
            >
              <p className="text-3xl font-bold tabular-nums">
                {data.pairs.length}
              </p>
            </StatCard>
            <StatCard
              icon={HeartHandshake}
              label="Closest Match"
              hint={
                strongestPair
                  ? `${strongestPair.leftUserName} + ${strongestPair.rightUserName}`
                  : "Highest taste similarity in this server"
              }
            >
              <p className="text-3xl font-bold tabular-nums">
                {strongestPair
                  ? formatSimilarity(strongestPair.similarity)
                  : "N/A"}
              </p>
            </StatCard>
          </div>

          {universe.nodes.length >= 2 && (
            <TasteUniverseMap server={server} universe={universe} />
          )}

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <Card className="min-w-0">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1.5">
                  <CardTitle className="flex items-center gap-2">
                    <Grid3x3 className="h-5 w-5 text-blue-400" />
                    Taste Matrix
                  </CardTitle>
                  <CardDescription>
                    Brighter cells mean stronger similarity between two users.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span>0%</span>
                  <span
                    className="h-2 w-24 rounded-full"
                    style={{
                      backgroundImage: `linear-gradient(90deg, ${getSimilarityFill(0)}, ${getSimilarityFill(1)})`,
                    }}
                  />
                  <span>100%</span>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="sticky left-0 z-10 min-w-40 bg-card">
                          User
                        </TableHead>
                        {data.users.map((user) => (
                          <TableHead
                            key={user.userId}
                            className="min-w-20 text-center"
                          >
                            <span className="flex items-center justify-center gap-1.5">
                              <HueDot hue={hueByUserId.get(user.userId)} />
                              <span className="truncate">{user.userName}</span>
                            </span>
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.matrix.map((row) => (
                        <TableRow key={row.userId}>
                          <TableCell className="sticky left-0 z-10 min-w-40 bg-card">
                            <div className="flex flex-col gap-1">
                              <span className="flex items-center gap-1.5 font-medium">
                                <HueDot hue={hueByUserId.get(row.userId)} />
                                {row.userName}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {row.itemCount} items, updated{" "}
                                <FormattedDate
                                  date={row.lastCalculatedAt}
                                  format="date"
                                />
                              </span>
                            </div>
                          </TableCell>
                          {row.cells.map((cell) => (
                            <TableCell
                              key={cell.userId}
                              className="p-1.5 text-center"
                            >
                              <SimilarityCell
                                cell={cell}
                                isSelf={cell.userId === row.userId}
                              />
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-blue-400" />
                  Closest Pairs
                </CardTitle>
                <CardDescription>
                  Top taste matches by cosine similarity
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-2">
                  {topPairs.map((pair, index) => (
                    <TopPairRow
                      key={`${pair.leftUserId}-${pair.rightUserId}`}
                      pair={pair}
                      rank={index + 1}
                      hueByUserId={hueByUserId}
                    />
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </Container>
  );
}
