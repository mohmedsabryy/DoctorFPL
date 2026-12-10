import { notFound } from "next/navigation";
import { PostEditorForm } from "@/components/admin/post-editor-form";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import {
  getAdminEditorBootstrap,
  getAdminPostById,
} from "@/server/services/content";
import { querySocialSettings } from "@/server/services/social-settings";

export const dynamic = "force-dynamic";

export default async function AdminEditPostPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale: raw, id } = await params;
  if (!isLocale(raw)) notFound();

  const [actor, bootstrap, post, socialSettings] = await Promise.all([
    getStaffActor(),
    getAdminEditorBootstrap(),
    getAdminPostById(id),
    querySocialSettings(),
  ]);

  if (!post) notFound();

  return (
    <Container>
      <PostEditorForm
        locale="ar"
        canPublish={canPublishContent(actor?.role)}
        bootstrap={bootstrap}
        initialPost={post}
        defaultSendTelegram={socialSettings.autoSendArticlesToTelegram}
      />
    </Container>
  );
}
