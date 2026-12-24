import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AdminHomepageManager } from "@/components/admin/admin-homepage-manager";
import { Container } from "@/components/container";
import { isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import { getAdminHomepageEditorData } from "@/server/services/homepage";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const dict = getDictionary("ar");
  return {
    title: dict.admin.homepageStudio.metaTitle,
  };
}

export default async function AdminHomepageStudioPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    redirect("/ar/admin");
  }

  const bootstrap = await getAdminHomepageEditorData();

  return (
    <Container>
      <AdminHomepageManager initialData={bootstrap} />
    </Container>
  );
}
