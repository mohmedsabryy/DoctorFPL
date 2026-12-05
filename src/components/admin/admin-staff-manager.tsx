"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, UserMinus, UserPlus } from "lucide-react";
import { updateStaffRoleAction } from "@/actions/admin-content";
import { LocalTime } from "@/components/local-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/user-avatar";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { toastError, toastSuccess } from "@/lib/toast";

type StaffMemberRow = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: string;
  createdAt: string;
};

export function AdminStaffManager({
  locale,
  currentUserId,
  members,
}: {
  locale: Locale;
  currentUserId: string;
  members: StaffMemberRow[];
}) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const copy = dict.admin.staff;
  const [emailInput, setEmailInput] = useState("");
  const [isPending, startTransition] = useTransition();

  const applyRole = (payload: {
    email?: string;
    userId?: string;
    role: "ADMIN" | "EDITOR" | "USER";
  }) => {
    startTransition(async () => {
      const res = await updateStaffRoleAction(payload);
      if (!res.ok) {
        toastError("admin-role-error", res.error);
        return;
      }
      toastSuccess("admin-role-updated", res.message);
      setEmailInput("");
      router.refresh();
    });
  };

  const handleGrantEditor = () =>
    applyRole({ email: emailInput.trim(), role: "EDITOR" });
  const handleGrantAdmin = () =>
    applyRole({ email: emailInput.trim(), role: "ADMIN" });
  const handleRevokeStaff = (userId: string) =>
    applyRole({ userId, role: "USER" });
  const resolveRoleLabel = (role: string) =>
    role === "ADMIN" ? dict.admin.roleAdmin : dict.admin.roleEditor;

  return (
    <div className="space-y-6">
      <div className="bg-hero-arena rounded-2xl p-5 text-white md:p-6">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-pitch/15 text-pitch">
            <ShieldCheck aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h1 className="font-heading text-2xl font-extrabold text-white">
              {copy.title}
            </h1>
            <p className="text-sm text-white/75">{copy.subtitle}</p>
          </div>
        </div>
      </div>

      {/* Quick Promote by Email */}
      <div className="fdr-toolbar-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center">
        <Input
          type="email"
          dir="ltr"
          value={emailInput}
          onChange={(e) => setEmailInput(e.target.value)}
          placeholder={copy.promotePlaceholder}
          className="flex-1 text-start"
        />
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isPending || !emailInput.trim()}
            onClick={handleGrantEditor}
            className="gap-1.5 rounded-xl"
          >
            <UserPlus aria-hidden="true" className="size-4" />
            <span>{copy.grantEditor}</span>
          </Button>
          <Button
            type="button"
            variant="default"
            disabled={isPending || !emailInput.trim()}
            onClick={handleGrantAdmin}
            className="gap-1.5 rounded-xl"
          >
            <ShieldCheck aria-hidden="true" className="size-4" />
            <span>{copy.grantAdmin}</span>
          </Button>
        </div>
      </div>

      {/* Staff List */}
      <div className="news-card-shell overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-700">
                <th className="px-4 py-3 text-start">{copy.colMember}</th>
                <th className="px-4 py-3 text-start">{copy.colEmail}</th>
                <th className="px-4 py-3 text-start">{copy.colRole}</th>
                <th className="px-4 py-3 text-start">{copy.colJoined}</th>
                <th className="px-4 py-3 text-end">
                  {dict.admin.dashboard.colActions}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {members.map((member) => {
                const isSelf = member.id === currentUserId;
                const roleLabel = resolveRoleLabel(member.role);
                return (
                  <tr key={member.id}>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar
                          image={member.image}
                          name={member.name}
                          email={member.email}
                          className="size-8 bg-navy text-xs text-white"
                        />
                        <span className="font-bold text-navy">{member.name}</span>
                      </div>
                    </td>
                    <td
                      dir="ltr"
                      className="px-4 py-3.5 text-start text-xs text-muted-foreground"
                    >
                      {member.email}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex rounded-full bg-navy px-2.5 py-0.5 text-chip-gw font-extrabold text-pitch">
                        {roleLabel}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-muted-foreground">
                      <LocalTime
                        iso={member.createdAt}
                        locale={locale}
                        variant="datetime"
                      />
                    </td>
                    <td className="px-4 py-3.5 text-end">
                      {!isSelf ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isPending}
                          onClick={() => handleRevokeStaff(member.id)}
                          className="h-8 gap-1 rounded-lg text-xs text-danger hover:bg-danger/10 hover:text-danger"
                        >
                          <UserMinus aria-hidden="true" className="size-3.5" />
                          <span>{copy.demoteToUser}</span>
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
