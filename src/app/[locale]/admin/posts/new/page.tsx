import { notFound } from "next/navigation";
import { PostEditorForm } from "@/components/admin/post-editor-form";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminEditorBootstrap } from "@/server/services/content";
import { querySocialSettings } from "@/server/services/social-settings";

export const dynamic = "force-dynamic";

export default async function AdminNewPostPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const [actor, bootstrap, socialSettings] = await Promise.all([
    getStaffActor(),
    getAdminEditorBootstrap(),
    querySocialSettings(),
  ]);

  return (
    <Container>
      <PostEditorForm
        locale="ar"
        canPublish={canPublishContent(actor?.role)}
        bootstrap={bootstrap}
        initialPost={null}
        defaultSendTelegram={socialSettings.autoSendArticlesToTelegram}
      />
    </Container>
  );
}
