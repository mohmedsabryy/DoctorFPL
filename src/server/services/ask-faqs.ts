import type { AskFaqCategory } from "@prisma/client";
import type {
  AskCustomFaqDto,
  AskFaqCategoryEnum,
  AskGuidedCategoryKey,
} from "@/lib/ask-types";
import { prisma } from "@/lib/prisma";
import { cachedRead, TAGS } from "@/server/services/cache";

const VALID_FAQ_CATEGORIES = new Set<AskFaqCategoryEnum>([
  "MY_TEAM",
  "MARKET",
  "FIXTURES_CLUBS",
  "INTEL",
  "EXCLUSIVE",
  "SITE_GUIDE",
]);

export function faqCategoryToGuidedKey(
  cat: AskFaqCategoryEnum
): AskGuidedCategoryKey {
  switch (cat) {
    case "MY_TEAM":
      return "my_team";
    case "MARKET":
      return "market";
    case "FIXTURES_CLUBS":
      return "fixtures_clubs";
    case "INTEL":
      return "intel";
    case "EXCLUSIVE":
      return "exclusive";
    case "SITE_GUIDE":
    default:
      return "site_guide";
  }
}

export function normalizeFaqCategory(raw: unknown): AskFaqCategoryEnum {
  if (
    typeof raw === "string" &&
    VALID_FAQ_CATEGORIES.has(raw as AskFaqCategoryEnum)
  ) {
    return raw as AskFaqCategoryEnum;
  }
  return "SITE_GUIDE";
}

/**
 * Validates optional CTA href so admins can link to any DoctorFPL section
 * (e.g. `/planner`, `/exclusive-teams/all-time`, `/live`) without open-redirect or XSS.
 */
export function sanitizeCustomFaqHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.length > 180) return null;
  if (/[\r\n\t\s<>]/.test(trimmed)) return null;
  // Strip accidental locale prefix (/ar/... or /en/...) so links localize dynamically
  const withoutLocale = trimmed.replace(/^\/(ar|en)(?=\/|$)/, "") || "/";
  return withoutLocale;
}

function toDto(row: {
  id: string;
  category: AskFaqCategory;
  questionAr: string;
  questionEn: string;
  answerAr: string;
  answerEn: string;
  ctaLabelAr: string | null;
  ctaLabelEn: string | null;
  ctaHref: string | null;
  sortOrder: number;
  active: boolean;
  updatedAt: Date;
}): AskCustomFaqDto {
  return {
    id: row.id,
    category: row.category as AskFaqCategoryEnum,
    questionAr: row.questionAr,
    questionEn: row.questionEn,
    answerAr: row.answerAr,
    answerEn: row.answerEn,
    ctaLabelAr: row.ctaLabelAr,
    ctaLabelEn: row.ctaLabelEn,
    ctaHref: row.ctaHref,
    sortOrder: row.sortOrder,
    active: row.active,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Raw uncached query (safe for check scripts & admin views). */
export async function queryActiveAskCustomFaqs(): Promise<AskCustomFaqDto[]> {
  const rows = await prisma.askCustomFaq.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  });
  return rows.map(toDto);
}

const cachedActiveAskCustomFaqs = cachedRead(
  async () => queryActiveAskCustomFaqs(),
  ["ask-custom-faqs-active-v1"],
  { revalidate: 600, tags: [TAGS.askFaqs] }
);

/** Reads active custom FAQs via Next cache when available, falling back cleanly in scripts. */
export async function getActiveAskCustomFaqs(): Promise<AskCustomFaqDto[]> {
  try {
    return await cachedActiveAskCustomFaqs();
  } catch {
    return queryActiveAskCustomFaqs();
  }
}

export async function listAllAskCustomFaqsAdmin(): Promise<AskCustomFaqDto[]> {
  const rows = await prisma.askCustomFaq.findMany({
    orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }],
  });
  return rows.map(toDto);
}

export async function getActiveAskCustomFaqById(
  id: string
): Promise<AskCustomFaqDto | null> {
  const list = await getActiveAskCustomFaqs();
  return list.find((item) => item.id === id) ?? null;
}

export type SaveAskCustomFaqInput = {
  category: AskFaqCategoryEnum;
  questionAr: string;
  questionEn: string;
  answerAr: string;
  answerEn: string;
  ctaLabelAr?: string | null;
  ctaLabelEn?: string | null;
  ctaHref?: string | null;
  sortOrder?: number;
  active?: boolean;
  createdBy?: string | null;
};

export async function createAskCustomFaq(
  input: SaveAskCustomFaqInput
): Promise<AskCustomFaqDto> {
  const created = await prisma.askCustomFaq.create({
    data: {
      category: input.category,
      questionAr: input.questionAr.trim(),
      questionEn: input.questionEn.trim(),
      answerAr: input.answerAr.trim(),
      answerEn: input.answerEn.trim(),
      ctaLabelAr: input.ctaLabelAr?.trim() || null,
      ctaLabelEn: input.ctaLabelEn?.trim() || null,
      ctaHref: sanitizeCustomFaqHref(input.ctaHref),
      sortOrder: Number.isFinite(input.sortOrder)
        ? Math.max(-999, Math.min(9999, Math.round(Number(input.sortOrder))))
        : 0,
      active: input.active ?? true,
      createdBy: input.createdBy ?? null,
    },
  });
  return toDto(created);
}

export async function updateAskCustomFaq(
  id: string,
  input: Partial<SaveAskCustomFaqInput>
): Promise<AskCustomFaqDto | null> {
  const existing = await prisma.askCustomFaq.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) return null;

  const updated = await prisma.askCustomFaq.update({
    where: { id },
    data: {
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.questionAr !== undefined
        ? { questionAr: input.questionAr.trim() }
        : {}),
      ...(input.questionEn !== undefined
        ? { questionEn: input.questionEn.trim() }
        : {}),
      ...(input.answerAr !== undefined
        ? { answerAr: input.answerAr.trim() }
        : {}),
      ...(input.answerEn !== undefined
        ? { answerEn: input.answerEn.trim() }
        : {}),
      ...(input.ctaLabelAr !== undefined
        ? { ctaLabelAr: input.ctaLabelAr?.trim() || null }
        : {}),
      ...(input.ctaLabelEn !== undefined
        ? { ctaLabelEn: input.ctaLabelEn?.trim() || null }
        : {}),
      ...(input.ctaHref !== undefined
        ? { ctaHref: sanitizeCustomFaqHref(input.ctaHref) }
        : {}),
      ...(input.sortOrder !== undefined && Number.isFinite(input.sortOrder)
        ? {
            sortOrder: Math.max(
              -999,
              Math.min(9999, Math.round(Number(input.sortOrder)))
            ),
          }
        : {}),
      ...(input.active !== undefined ? { active: Boolean(input.active) } : {}),
    },
  });
  return toDto(updated);
}

export async function deleteAskCustomFaq(id: string): Promise<boolean> {
  const existing = await prisma.askCustomFaq.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) return false;
  await prisma.askCustomFaq.delete({ where: { id } });
  return true;
}
