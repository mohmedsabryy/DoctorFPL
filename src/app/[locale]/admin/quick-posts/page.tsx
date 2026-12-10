import { notFound } from "next/navigation";
import { QuickPostsStudio } from "@/components/admin/quick-posts-studio";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import {
  getAdminEditorBootstrap,
  getAdminQuickPostsDashboard,
} from "@/server/services/content";
import { querySocialSettings } from "@/server/services/social-settings";

export const dynamic = "force-dynamic";

export default async function AdminQuickPostsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const resolvedSearch = await searchParams;
  const rawEdit = resolvedSearch.edit;
  const initialEditId =
    typeof rawEdit === "string"
      ? rawEdit
      : Array.isArray(rawEdit)
        ? (rawEdit[0] ?? null)
        : null;

  const [actor, bootstrap, items, socialSettings] = await Promise.all([
    getStaffActor(),
    getAdminEditorBootstrap(),
    getAdminQuickPostsDashboard(),
    querySocialSettings(),
  ]);

  return (
    <Container>
      <QuickPostsStudio
        canPublish={canPublishContent(actor?.role)}
        bootstrap={bootstrap}
        items={items}
        initialEditId={initialEditId}
        defaultSendTelegram={socialSettings.autoSendArticlesToTelegram}
      />
    </Container>
  );
}
