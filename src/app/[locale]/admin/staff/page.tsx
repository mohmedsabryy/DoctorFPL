import { notFound, redirect } from "next/navigation";
import { AdminStaffManager } from "@/components/admin/admin-staff-manager";
import { Container } from "@/components/container";
import { isLocale, localePath } from "@/i18n/config";
import { getStaffActor } from "@/lib/admin-auth";
import { getAdminStaffMembers } from "@/server/services/content";

export const dynamic = "force-dynamic";

export default async function AdminStaffPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    redirect(localePath(locale, "/admin"));
  }

  const members = await getAdminStaffMembers();

  return (
    <Container>
      <AdminStaffManager
        locale="ar"
        currentUserId={actor.id}
        members={members.map((m) => ({
          id: m.id,
          name: m.name,
          email: m.email,
          image: m.image,
          role: m.role,
          createdAt: m.createdAt.toISOString(),
        }))}
      />
    </Container>
  );
}
