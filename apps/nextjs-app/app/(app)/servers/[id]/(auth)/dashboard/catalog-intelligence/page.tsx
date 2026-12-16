import { Sparkles } from "lucide-react";
import { redirect } from "next/navigation";
import { Container } from "@/components/Container";
import { PageTitle } from "@/components/PageTitle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { normalizeCatalogIntelligenceType } from "@/lib/catalog-intelligence";
import { getCatalogIntelligence } from "@/lib/db/catalog-intelligence";
import { getServer } from "@/lib/db/server";
import { isUserAdmin } from "@/lib/db/users";
import { CatalogIntelligenceView } from "./CatalogIntelligenceView";

export default async function CatalogIntelligencePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const [{ id }, rawSearchParams] = await Promise.all([params, searchParams]);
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

  const itemType = normalizeCatalogIntelligenceType(rawSearchParams.type);
  const data = await getCatalogIntelligence({
    serverId: server.id,
    itemType,
  });

  return (
    <Container>
      <PageTitle
        title="Catalog Intelligence"
        subtitle="Admin-only insights comparing your unwatched library against active user taste profiles."
      />

      {data.status === "missing-profiles" ? (
        <Alert>
          <Sparkles />
          <AlertTitle>No user taste profiles generated</AlertTitle>
          <AlertDescription>
            Generate user taste embeddings before running catalog intelligence
            analytics.
          </AlertDescription>
        </Alert>
      ) : data.status === "no-embedded-items" ? (
        <Alert>
          <Sparkles />
          <AlertTitle>No embedded catalog items</AlertTitle>
          <AlertDescription>
            Generate movie and series embeddings before inspecting catalog
            intelligence.
          </AlertDescription>
        </Alert>
      ) : (
        <CatalogIntelligenceView
          data={data}
          itemType={itemType}
          server={server}
        />
      )}
    </Container>
  );
}
