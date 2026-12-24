"use server";

import { revalidatePath } from "next/cache";
import { getDictionary } from "@/i18n/dictionaries";
import { getStaffActor } from "@/lib/admin-auth";
import {
  DEFAULT_HOMEPAGE_CONFIG,
  type HomepageConfig,
} from "@/lib/homepage-config";
import { actionLocale } from "@/lib/session";
import { saveHomepageConfig } from "@/server/services/homepage";

async function requireAdminActor() {
  const locale = await actionLocale();
  const dict = getDictionary(locale);
  const actor = await getStaffActor();
  if (!actor || actor.role !== "ADMIN") {
    return {
      ok: false as const,
      error: dict.admin.forbiddenBody,
      dict,
    };
  }
  return { ok: true as const, actor, dict };
}

export async function saveHomepageConfigAction(
  input: unknown
): Promise<
  | { ok: true; config: HomepageConfig; message: string }
  | { ok: false; error: string }
> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };

  const saved = await saveHomepageConfig(input);

  revalidatePath("/ar");
  revalidatePath("/en");
  revalidatePath("/ar/admin/homepage");

  return {
    ok: true,
    config: saved,
    message: auth.dict.admin.homepageStudio.savedToast,
  };
}

export async function resetHomepageConfigAction(): Promise<
  | { ok: true; config: HomepageConfig; message: string }
  | { ok: false; error: string }
> {
  const auth = await requireAdminActor();
  if (!auth.ok) return { ok: false, error: auth.error };

  const saved = await saveHomepageConfig(DEFAULT_HOMEPAGE_CONFIG);

  revalidatePath("/ar");
  revalidatePath("/en");
  revalidatePath("/ar/admin/homepage");

  return {
    ok: true,
    config: saved,
    message: auth.dict.admin.homepageStudio.resetToast,
  };
}
