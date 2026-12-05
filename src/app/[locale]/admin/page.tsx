import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPostsTable } from "@/components/admin/admin-posts-table";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminPostsDashboard } from "@/server/services/content";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  return {
    title: getDictionary(locale).admin.metaTitle,
  };
}

export default async function AdminDashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const [actor, dashboard] = await Promise.all([
    getStaffActor(),
    getAdminPostsDashboard(),
  ]);

  return (
    <Container>
      <AdminPostsTable
        locale="ar"
        canPublish={canPublishContent(actor?.role)}
        kpis={dashboard.kpis}
        items={dashboard.items}
      />
    </Container>
  );
}
