import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminLineupsBoard } from "@/components/admin/admin-lineups-board";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminLineupsBoard } from "@/server/services/lineups";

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
    title: `${dict.admin.lineups.title} — ${dict.admin.metaTitle}`,
  };
}

export default async function AdminLineupsPage({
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
    getAdminLineupsBoard(requestedGw),
  ]);

  return (
    <Container>
      <AdminLineupsBoard
        board={board}
        canPublish={canPublishContent(actor?.role)}
      />
    </Container>
  );
}
