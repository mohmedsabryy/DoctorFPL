import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { AdminTopBar } from "@/components/admin/admin-top-bar";
import { Container } from "@/components/container";
import { Button } from "@/components/ui/button";
import { isLocale, localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { requireStaffPageAccess } from "@/lib/admin-auth";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  // Admin Studio is strictly Arabic-only per owner preference
  if (raw !== "ar") {
    redirect("/ar/admin");
  }

  const access = await requireStaffPageAccess("ar", "/admin");
  const dict = getDictionary("ar");

  if (access.status === "forbidden") {
    return (
      <div dir="rtl" className="flex min-h-dvh flex-col bg-canvas">
        <Container className="flex flex-1 items-center justify-center py-16">
          <div className="news-card-shell w-full max-w-md rounded-2xl p-8 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-danger/10 text-danger">
              <ShieldAlert aria-hidden="true" className="size-6" />
            </div>
            <h1 className="mt-4 font-heading text-xl font-extrabold text-navy">
              {dict.admin.forbiddenTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {dict.admin.forbiddenBody}
            </p>
            <div className="mt-6">
              <Button asChild variant="default" className="w-full rounded-xl">
                <Link href={localePath("ar", "/")}>
                  {dict.admin.forbiddenBackHome}
                </Link>
              </Button>
            </div>
          </div>
        </Container>
      </div>
    );
  }

  return <AdminTopBar actor={access.actor}>{children}</AdminTopBar>;
}
