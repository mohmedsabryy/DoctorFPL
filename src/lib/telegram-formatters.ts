import type { DeadlineTier } from "@prisma/client";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { EditorialKind } from "@/lib/content-types";
import { formatTenthsPrice } from "@/lib/price-changes-engine";

function stripHtmlToPlainText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function buildCleanTeaser(
  explicitExcerpt: string | null | undefined,
  bodyHtml: string | null | undefined,
  maxLen = 280
): string {
  const source =
    explicitExcerpt?.trim() || stripHtmlToPlainText(bodyHtml);
  if (!source) return "";
  if (source.length <= maxLen) return source;
  return `${source.slice(0, maxLen - 1).trimEnd()}…`;
}

export type PriceMoverTelegramItem = {
  playerId: number;
  webName: string;
  teamShort: string;
  positionShort?: string;
  oldCost: number;
  newCost: number;
  delta: number;
  selectedByPercent?: number;
};

export type PricePredictionTelegramItem = {
  playerId: number;
  webName: string;
  teamShort: string;
  nowCost: number;
  priceChangePercent: number;
  tonightLikelihood: number;
  selectedByPercent?: number;
};

export type SquadAvailabilityFlag = {
  webName: string;
  teamShort: string;
  status: string;
  chanceOfPlaying: number | null;
};

export function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Truncates Telegram HTML safely without slicing through an open HTML tag or
 * HTML entity, and automatically closes any unclosed formatting tags (`<b>`,
 * `<i>`, `<u>`, `<s>`, `<code>`, `<a>`) in reverse order so Telegram never
 * rejects the payload with `400 Bad Request: can't parse entities`.
 */
export function truncateTelegramHtml(html: string, maxLength: number): string {
  if (html.length <= maxLength) return html;
  const budget = Math.max(40, maxLength - 24);
  const tagStack: string[] = [];
  let i = 0;
  let out = "";

  while (i < html.length && out.length < budget) {
    const ch = html[i]!;

    if (ch === "<") {
      const closeIdx = html.indexOf(">", i);
      if (closeIdx === -1) break;
      const fullTag = html.slice(i, closeIdx + 1);
      if (out.length + fullTag.length > budget) break;

      const closingMatch = fullTag.match(/^<\/([a-z]+)\s*>$/i);
      const openingMatch = fullTag.match(/^<([a-z]+)(?:\s[^>]*)?>$/i);

      if (closingMatch?.[1]) {
        const tagName = closingMatch[1].toLowerCase();
        const stackIdx = tagStack.lastIndexOf(tagName);
        if (stackIdx !== -1) tagStack.splice(stackIdx, 1);
      } else if (openingMatch?.[1] && !fullTag.endsWith("/>")) {
        tagStack.push(openingMatch[1].toLowerCase());
      }

      out += fullTag;
      i = closeIdx + 1;
      continue;
    }

    if (ch === "&") {
      const semiIdx = html.indexOf(";", i);
      if (semiIdx !== -1 && semiIdx - i <= 10) {
        const entity = html.slice(i, semiIdx + 1);
        if (out.length + entity.length > budget) break;
        out += entity;
        i = semiIdx + 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  out = out.trimEnd();
  if (i < html.length) {
    out += "…";
  }

  for (let k = tagStack.length - 1; k >= 0; k -= 1) {
    out += `</${tagStack[k]}>`;
  }

  return out;
}

export function resolvePublicSiteBaseUrl(): string {
  const pub = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (pub) return pub.replace(/\/+$/, "");
  const authUrl = process.env.BETTER_AUTH_URL?.trim();
  if (authUrl) return authUrl.replace(/\/+$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

function formatPriceArrow(
  locale: Locale,
  oldCost: number,
  newCost: number
): string {
  const oldStr = formatTenthsPrice(oldCost);
  const newStr = formatTenthsPrice(newCost);
  return locale === "ar" ? `${oldStr} ⬅️ ${newStr}` : `${oldStr} ➡️ ${newStr}`;
}

/**
 * Formats the official nightly FPL Price Changes message (with crisp emojis,
 * separated risers/fallers, and optional personalized squad highlight).
 */
export function formatOfficialPriceChangesMessage({
  locale,
  gameweekId,
  changeDate,
  risers,
  fallers,
  ownedPlayerIds,
  maxItemsPerGroup = 18,
}: {
  locale: Locale;
  gameweekId: number;
  changeDate: string;
  risers: ReadonlyArray<PriceMoverTelegramItem>;
  fallers: ReadonlyArray<PriceMoverTelegramItem>;
  ownedPlayerIds?: ReadonlySet<number>;
  maxItemsPerGroup?: number;
}): {
  html: string;
  plainText: string;
  button: { text: string; url: string };
} {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const pageUrl = `${baseUrl}${localePath(locale, "/price-changes")}`;

  const sections: string[] = [];
  const plainSections: string[] = [];

  const title = tg.priceOfficialTitle;
  const meta = format(tg.priceOfficialMeta, {
    gw: gameweekId,
    date: changeDate,
    risers: risers.length,
    fallers: fallers.length,
  });

  sections.push(`<b>${escapeTelegramHtml(title)}</b>\n${escapeTelegramHtml(meta)}`);
  plainSections.push(`${title}\n${meta}`);

  if (risers.length === 0 && fallers.length === 0) {
    sections.push(escapeTelegramHtml(tg.priceNoChanges));
    plainSections.push(tg.priceNoChanges);
  } else {
    if (risers.length > 0) {
      const shown = risers.slice(0, maxItemsPerGroup);
      const lines = shown.map((p) => {
        const own =
          typeof p.selectedByPercent === "number" && p.selectedByPercent > 0
            ? ` (${p.selectedByPercent.toFixed(1)}%)`
            : "";
        const arrow = formatPriceArrow(locale, p.oldCost, p.newCost);
        const line = `▲ ${p.webName} (${p.teamShort}) • ${arrow}${own}`;
        return {
          html: `<b>▲ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(p.teamShort)}) • ${escapeTelegramHtml(arrow)}${escapeTelegramHtml(own)}`,
          plain: line,
        };
      });
      const overflow =
        risers.length > maxItemsPerGroup
          ? format(dict.social.cardMoreCount, {
              count: risers.length - maxItemsPerGroup,
            })
          : null;

      sections.push(
        [
          `<b>${escapeTelegramHtml(tg.priceRisersHeader)}</b>`,
          ...lines.map((l) => l.html),
          overflow ? `<i>${escapeTelegramHtml(overflow)}</i>` : "",
        ]
          .filter(Boolean)
          .join("\n")
      );
      plainSections.push(
        [tg.priceRisersHeader, ...lines.map((l) => l.plain), overflow ?? ""]
          .filter(Boolean)
          .join("\n")
      );
    }

    if (fallers.length > 0) {
      const shown = fallers.slice(0, maxItemsPerGroup);
      const lines = shown.map((p) => {
        const own =
          typeof p.selectedByPercent === "number" && p.selectedByPercent > 0
            ? ` (${p.selectedByPercent.toFixed(1)}%)`
            : "";
        const arrow = formatPriceArrow(locale, p.oldCost, p.newCost);
        const line = `▼ ${p.webName} (${p.teamShort}) • ${arrow}${own}`;
        return {
          html: `<b>▼ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(p.teamShort)}) • ${escapeTelegramHtml(arrow)}${escapeTelegramHtml(own)}`,
          plain: line,
        };
      });
      const overflow =
        fallers.length > maxItemsPerGroup
          ? format(dict.social.cardMoreCount, {
              count: fallers.length - maxItemsPerGroup,
            })
          : null;

      sections.push(
        [
          `<b>${escapeTelegramHtml(tg.priceFallersHeader)}</b>`,
          ...lines.map((l) => l.html),
          overflow ? `<i>${escapeTelegramHtml(overflow)}</i>` : "",
        ]
          .filter(Boolean)
          .join("\n")
      );
      plainSections.push(
        [tg.priceFallersHeader, ...lines.map((l) => l.plain), overflow ?? ""]
          .filter(Boolean)
          .join("\n")
      );
    }
  }

  // Personalized squad highlight for Personal Bot DMs
  if (ownedPlayerIds && ownedPlayerIds.size > 0) {
    const ownedRisers = risers.filter((p) => ownedPlayerIds.has(p.playerId));
    const ownedFallers = fallers.filter((p) => ownedPlayerIds.has(p.playerId));
    if (ownedRisers.length > 0 || ownedFallers.length > 0) {
      const squadLinesHtml: string[] = [
        `<b>${escapeTelegramHtml(tg.priceSquadHeader)}</b>`,
      ];
      const squadLinesPlain: string[] = [tg.priceSquadHeader];
      for (const p of ownedRisers) {
        const diff = `+${formatTenthsPrice(Math.abs(p.delta))}`;
        squadLinesHtml.push(
          `🟢 <b>▲ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(diff)} → ${escapeTelegramHtml(formatTenthsPrice(p.newCost))})`
        );
        squadLinesPlain.push(
          `🟢 ▲ ${p.webName} (${diff} → ${formatTenthsPrice(p.newCost)})`
        );
      }
      for (const p of ownedFallers) {
        const diff = `-${formatTenthsPrice(Math.abs(p.delta))}`;
        squadLinesHtml.push(
          `🔴 <b>▼ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(diff)} → ${escapeTelegramHtml(formatTenthsPrice(p.newCost))})`
        );
        squadLinesPlain.push(
          `🔴 ▼ ${p.webName} (${diff} → ${formatTenthsPrice(p.newCost)})`
        );
      }
      sections.push(squadLinesHtml.join("\n"));
      plainSections.push(squadLinesPlain.join("\n"));
    }
  }

  sections.push(`<i>${escapeTelegramHtml(tg.priceFooter)}</i>`);
  plainSections.push(`${tg.priceFooter}\n${pageUrl}`);

  return {
    html: sections.join("\n\n"),
    plainText: plainSections.join("\n\n"),
    button: {
      text: tg.priceOpenButton,
      url: pageUrl,
    },
  };
}

/**
 * Formats the Pre-Midnight 95%+ Price Warning message.
 */
export function formatPreMidnightPriceWarningMessage({
  locale,
  gameweekId,
  leadHours,
  risers,
  fallers,
  ownedPlayerIds,
  maxItemsPerGroup = 10,
}: {
  locale: Locale;
  gameweekId: number;
  leadHours: number;
  risers: ReadonlyArray<PricePredictionTelegramItem>;
  fallers: ReadonlyArray<PricePredictionTelegramItem>;
  ownedPlayerIds?: ReadonlySet<number>;
  maxItemsPerGroup?: number;
}): {
  html: string;
  plainText: string;
  button: { text: string; url: string };
} {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const baseUrl = resolvePublicSiteBaseUrl();
  const pageUrl = `${baseUrl}${localePath(locale, "/price-changes")}`;

  const sections: string[] = [];
  const plainSections: string[] = [];

  const meta = format(tg.pricePredictMeta, {
    hours: leadHours,
    gw: gameweekId,
  });
  sections.push(
    `<b>${escapeTelegramHtml(tg.pricePredictTitle)}</b>\n${escapeTelegramHtml(meta)}`
  );
  plainSections.push(`${tg.pricePredictTitle}\n${meta}`);

  if (risers.length > 0) {
    const shown = risers.slice(0, maxItemsPerGroup);
    const rowsHtml = shown.map(
      (p) =>
        `🟢 <b>▲ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(p.teamShort)} • ${escapeTelegramHtml(formatTenthsPrice(p.nowCost))}) — <b>+${Math.round(p.priceChangePercent)}%</b>`
    );
    const rowsPlain = shown.map(
      (p) =>
        `🟢 ▲ ${p.webName} (${p.teamShort} • ${formatTenthsPrice(p.nowCost)}) — +${Math.round(p.priceChangePercent)}%`
    );
    sections.push(
      [`<b>${escapeTelegramHtml(tg.pricePredictRisersHeader)}</b>`, ...rowsHtml].join("\n")
    );
    plainSections.push([tg.pricePredictRisersHeader, ...rowsPlain].join("\n"));
  }

  if (fallers.length > 0) {
    const shown = fallers.slice(0, maxItemsPerGroup);
    const rowsHtml = shown.map(
      (p) =>
        `🔴 <b>▼ ${escapeTelegramHtml(p.webName)}</b> (${escapeTelegramHtml(p.teamShort)} • ${escapeTelegramHtml(formatTenthsPrice(p.nowCost))}) — <b>${Math.round(p.priceChangePercent)}%</b>`
    );
    const rowsPlain = shown.map(
      (p) =>
        `🔴 ▼ ${p.webName} (${p.teamShort} • ${formatTenthsPrice(p.nowCost)}) — ${Math.round(p.priceChangePercent)}%`
    );
    sections.push(
      [`<b>${escapeTelegramHtml(tg.pricePredictFallersHeader)}</b>`, ...rowsHtml].join("\n")
    );
    plainSections.push([tg.pricePredictFallersHeader, ...rowsPlain].join("\n"));
  }

  if (ownedPlayerIds && ownedPlayerIds.size > 0) {
    const ownedRisks = [
      ...fallers.filter((p) => ownedPlayerIds.has(p.playerId)),
      ...risers.filter((p) => ownedPlayerIds.has(p.playerId)),
    ];
    if (ownedRisks.length > 0) {
      const sqHtml = [`<b>${escapeTelegramHtml(tg.pricePredictSquadHeader)}</b>`];
      const sqPlain = [tg.pricePredictSquadHeader];
      for (const p of ownedRisks) {
        const line =
          p.priceChangePercent >= 0
            ? format(tg.pricePredictSquadRise, {
                name: p.webName,
                pct: `+${Math.round(p.priceChangePercent)}`,
              })
            : format(tg.pricePredictSquadFall, {
                name: p.webName,
                pct: String(Math.round(p.priceChangePercent)),
              });
        sqHtml.push(escapeTelegramHtml(line));
        sqPlain.push(line);
      }
      sections.push(sqHtml.join("\n"));
      plainSections.push(sqPlain.join("\n"));
    }
  }

  sections.push(`<i>${escapeTelegramHtml(tg.pricePredictFooter)}</i>`);
  plainSections.push(`${tg.pricePredictFooter}\n${pageUrl}`);

  return {
    html: sections.join("\n\n"),
    plainText: plainSections.join("\n\n"),
    button: {
      text: tg.priceOpenButton,
      url: pageUrl,
    },
  };
}

/**
 * Formats a Gameweek Deadline Reminder message (with urgency emojis, first
 * match kickoff, and optional personalized squad health check for Bot DMs).
 */
export function formatDeadlineReminderMessage({
  locale,
  gameweekId,
  tier,
  deadlineIso,
  firstMatchLabel,
  squadCheck,
}: {
  locale: Locale;
  gameweekId: number;
  tier: DeadlineTier;
  deadlineIso: string;
  firstMatchLabel?: string | null;
  squadCheck?: {
    flaggedPlayers: SquadAvailabilityFlag[];
    captainName: string | null;
  } | null;
}): {
  html: string;
  buttons: Array<Array<{ text: string; url: string }>>;
} {
  const dict = getDictionary(locale);
  const tg = dict.social.tg;
  const tiersCopy = dict.settings.notifications.tiers;
  const baseUrl = resolvePublicSiteBaseUrl();

  const isUrgent = tier === "T30M" || tier === "T10M";
  const titleTemplate = isUrgent ? tg.deadlineUrgentTitle : tg.deadlineTitle;
  const title = format(titleTemplate, { gw: gameweekId });

  const tierHuman = tiersCopy[tier];
  const countdown = format(tg.deadlineCountdown, { remaining: tierHuman });

  const deadlineDate = new Date(deadlineIso);
  const formattedDeadline = Number.isNaN(deadlineDate.getTime())
    ? deadlineIso
    : new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
        hour12: false,
      }).format(deadlineDate) + " UTC";

  const detailLines: string[] = [
    format(tg.deadlineTimeLabel, { time: formattedDeadline }),
  ];
  if (firstMatchLabel) {
    detailLines.push(
      format(tg.deadlineFirstMatchLabel, { match: firstMatchLabel })
    );
  }

  const sections: string[] = [
    `<b>${escapeTelegramHtml(title)}</b>\n${escapeTelegramHtml(countdown)}`,
    detailLines.map((l) => escapeTelegramHtml(l)).join("\n"),
  ];

  if (squadCheck) {
    const sqLines: string[] = [
      `<b>${escapeTelegramHtml(tg.deadlineSquadHeader)}</b>`,
    ];
    if (squadCheck.flaggedPlayers.length > 0) {
      sqLines.push(
        escapeTelegramHtml(
          format(tg.deadlineSquadFlagged, {
            count: squadCheck.flaggedPlayers.length,
          })
        )
      );
      for (const fp of squadCheck.flaggedPlayers.slice(0, 6)) {
        const pctTag =
          typeof fp.chanceOfPlaying === "number"
            ? `${fp.chanceOfPlaying}%`
            : fp.status.toUpperCase();
        sqLines.push(
          `• <b>${escapeTelegramHtml(fp.webName)}</b> (${escapeTelegramHtml(fp.teamShort)}) — ${escapeTelegramHtml(pctTag)}`
        );
      }
    } else {
      sqLines.push(escapeTelegramHtml(tg.deadlineSquadAllFit));
    }

    if (squadCheck.captainName) {
      sqLines.push(
        escapeTelegramHtml(
          format(tg.deadlineSquadCaptain, { captain: squadCheck.captainName })
        )
      );
    }
    sections.push(sqLines.join("\n"));
  }

  sections.push(`<i>${escapeTelegramHtml(tg.deadlineFooter)}</i>`);

  return {
    html: sections.join("\n\n"),
    buttons: [
      [
        {
          text: tg.deadlinePlannerBtn,
          url: `${baseUrl}${localePath(locale, "/planner")}`,
        },
        {
          text: tg.deadlineNewsBtn,
          url: `${baseUrl}${localePath(locale, "/news")}`,
        },
      ],
      [
        {
          text: tg.deadlinePricesBtn,
          url: `${baseUrl}${localePath(locale, "/price-changes")}`,
        },
      ],
    ],
  };
}

/**
 * Formats an Editorial Post (Article / Quick Post / Leak / Press Conference / Tip)
 * for Telegram Channels & Personal Bot DMs, AND returns a Facebook-ready plain
 * text copy with clean emojis.
 */
export function formatEditorialTelegramMessage({
  locale,
  kind,
  slug,
  gameweekId,
  clubLabel,
  headline,
  excerpt,
  bodyHtml,
  taggedPlayers,
}: {
  locale: Locale;
  kind: EditorialKind;
  slug: string;
  gameweekId: number | null;
  clubLabel: string | null;
  headline: string;
  excerpt: string | null;
  bodyHtml: string | null;
  taggedPlayers?: ReadonlyArray<{ webName: string; nowCost: number }>;
}): {
  html: string;
  facebookText: string;
  postUrl: string;
  button: { text: string; url: string };
} {
  const dict = getDictionary(locale);
  const copy = dict.news.telegramAlert;
  const baseUrl = resolvePublicSiteBaseUrl();

  const prefix =
    kind === "QUICK_POST"
      ? copy.quickPostPrefix
      : kind === "LEAK"
        ? copy.leakPrefix
        : kind === "PRESS_CONFERENCE"
          ? copy.pressPrefix
          : kind === "TIP"
            ? copy.tipPrefix
            : copy.articlePrefix;

  const gwLabel = gameweekId ? `⚽ ${format(copy.gwTag, { gw: gameweekId })}` : null;
  const badgeParts = [prefix, clubLabel, gwLabel].filter(
    (part): part is string => Boolean(part)
  );
  const headerHtml = badgeParts
    .map((part) => `<b>${escapeTelegramHtml(part)}</b>`)
    .join(" • ");
  const headerPlain = badgeParts.join(" • ");

  // For QUICK_POST, preserve the full clean text (up to 780 chars) so Admins
  // can copy straight to Facebook and Telegram readers get the complete update.
  const fullPlain = stripHtmlToPlainText(bodyHtml);
  const bodySnippet =
    kind === "QUICK_POST"
      ? fullPlain.length <= 780
        ? fullPlain
        : `${fullPlain.slice(0, 777).trimEnd()}…`
      : buildCleanTeaser(excerpt, bodyHtml, 280) || "";

  const playersSummary =
    taggedPlayers && taggedPlayers.length > 0
      ? format(copy.playersLine, {
          players: taggedPlayers
            .slice(0, 4)
            .map((p) => `${p.webName} (${formatTenthsPrice(p.nowCost)})`)
            .join(" • "),
        })
      : "";

  const postUrl =
    kind === "QUICK_POST"
      ? `${baseUrl}${localePath(locale, "/news")}#${slug}`
      : `${baseUrl}${localePath(locale, `/news/${slug}`)}`;

  const htmlSections = [
    headerHtml,
    headline.trim() ? `<b>${escapeTelegramHtml(headline.trim())}</b>` : "",
    bodySnippet ? escapeTelegramHtml(bodySnippet) : "",
    playersSummary ? `<i>${escapeTelegramHtml(playersSummary)}</i>` : "",
  ].filter(Boolean);

  const fbSections = [
    headerPlain,
    headline.trim() ? `📌 ${headline.trim()}` : "",
    kind === "QUICK_POST" ? fullPlain : bodySnippet,
    playersSummary,
    `👇 ${copy.readMore}\n${postUrl}`,
  ].filter(Boolean);

  return {
    html: htmlSections.join("\n\n"),
    facebookText: fbSections.join("\n\n"),
    postUrl,
    button: {
      text: copy.openButton,
      url: postUrl,
    },
  };
}
