import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPressBoard } from "@/components/admin/admin-press-board";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminPressConferencesBoard } from "@/server/services/press-conferences";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: `${dict.admin.press.title} — ${dict.admin.metaTitle}`,
  };
}

export default async function AdminPressConferencesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ gw?: string }>;
}) {
  const [{ locale: raw }, sp] = await Promise.all([params, searchParams]);
  if (!isLocale(raw)) notFound();

  const parsedGw = sp.gw ? Number.parseInt(sp.gw, 10) : null;
  const requestedGw =
    parsedGw && Number.isInteger(parsedGw) && parsedGw >= 1 ? parsedGw : null;

  const [actor, board] = await Promise.all([
    getStaffActor(),
    getAdminPressConferencesBoard(requestedGw),
  ]);

  return (
    <Container>
      <AdminPressBoard
        board={board}
        canPublish={canPublishContent(actor?.role)}
      />
    </Container>
  );
}
