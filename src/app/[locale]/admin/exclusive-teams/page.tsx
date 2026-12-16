import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminExclusiveBoard } from "@/components/admin/admin-exclusive-board";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import { listAdminExclusiveStars } from "@/server/services/exclusive-teams";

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
    title: `${dict.admin.exclusive.title} — ${dict.admin.metaTitle}`,
  };
}

export default async function AdminExclusiveTeamsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const actor = await getStaffActor();
  const isAdmin = actor?.role === "ADMIN";
  const data = isAdmin
    ? await listAdminExclusiveStars()
    : {
        stars: [],
        clubs: [],
        counts: {
          FOOTBALLERS: 0,
          ALL_TIME: 0,
          ARAB_CREATORS: 0,
          FPL_CREATORS: 0,
        },
      };

  return (
    <Container>
      <AdminExclusiveBoard
        initialStars={data.stars}
        clubs={data.clubs}
        initialCounts={data.counts}
        isAdmin={isAdmin}
      />
    </Container>
  );
}
