import { notFound, redirect } from "next/navigation";
import { AdminThumbnailStudio } from "@/components/admin/admin-thumbnail-studio";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getStudioBoardData } from "@/server/services/studio";

export const dynamic = "force-dynamic";

export default async function AdminThumbnailsPage({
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

  const { data } = await getStudioBoardData();

  return (
    <Container>
      <AdminThumbnailStudio
        locale={raw}
        players={data?.players ?? []}
        currentGwId={data?.currentGwId ?? null}
      />
    </Container>
  );
}
