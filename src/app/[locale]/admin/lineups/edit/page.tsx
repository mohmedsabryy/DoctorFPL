import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LineupEditorWorkspace } from "@/components/admin/lineup-editor-workspace";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { canPublishContent, getStaffActor } from "@/lib/admin-auth";
import { getAdminLineupEditorData } from "@/server/services/lineups";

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

export default async function AdminLineupEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ gw?: string; team?: string }>;
}) {
  const [{ locale: raw }, sp] = await Promise.all([params, searchParams]);
  if (!isLocale(raw)) notFound();

  const parsedGw = sp.gw ? Number.parseInt(sp.gw, 10) : null;
  const parsedTeam = sp.team ? Number.parseInt(sp.team, 10) : null;
  const requestedGw =
    parsedGw && Number.isInteger(parsedGw) && parsedGw >= 1 ? parsedGw : null;
  const requestedTeam =
    parsedTeam && Number.isInteger(parsedTeam) && parsedTeam >= 1
      ? parsedTeam
      : null;

  const [actor, data] = await Promise.all([
    getStaffActor(),
    getAdminLineupEditorData(requestedGw, requestedTeam),
  ]);

  return (
    <Container>
      <LineupEditorWorkspace
        key={`gw-${data.gameweekId}-team-${data.team.id}`}
        data={data}
        canPublish={canPublishContent(actor?.role)}
      />
    </Container>
  );
}
