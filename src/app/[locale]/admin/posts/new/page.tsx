import { notFound } from "next/navigation";
import { PostEditorForm } from "@/components/admin/post-editor-form";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminEditorBootstrap } from "@/server/services/content";

export const dynamic = "force-dynamic";

export default async function AdminNewPostPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const [actor, bootstrap] = await Promise.all([
    getStaffActor(),
    getAdminEditorBootstrap(),
  ]);

  return (
    <Container>
      <PostEditorForm
        locale="ar"
        canPublish={canPublishContent(actor?.role)}
        bootstrap={bootstrap}
        initialPost={null}
      />
    </Container>
  );
}
