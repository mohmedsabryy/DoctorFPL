import { notFound, redirect } from "next/navigation";
import { AdminShareCardsPanel } from "@/components/admin/admin-share-cards-panel";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { resolvePublicSiteBaseUrl } from "@/lib/telegram-formatters";
import { listShareCards } from "@/server/services/share-cards";

export const dynamic = "force-dynamic";

export default async function AdminShareCardsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const actor = await getStaffActor();
  if (!actor || !canPublishContent(actor.role)) {
    redirect("/ar/admin");
  }

  const cards = await listShareCards(80);
  const publicBaseUrl = resolvePublicSiteBaseUrl();

  return (
    <Container>
      <AdminShareCardsPanel
        initialCards={cards}
        publicBaseUrl={publicBaseUrl}
      />
    </Container>
  );
}
