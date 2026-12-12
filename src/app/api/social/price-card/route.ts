import { NextResponse, type NextRequest } from "next/server";
import { isLocale, type Locale } from "@/i18n/config";
import { loadPriceChangesBoard } from "@/server/services/price-changes";
import {
  renderPriceChangesCardResponse,
  type PriceCardAspect,
  type PriceCardMode,
  type PriceCardPlayerRow,
} from "@/server/services/price-card-image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Generates a live high-res DoctorFPL Price Changes PNG card:
 * - `?locale=ar|en` (default `ar`)
 * - `?mode=official|predictions` (default `official`, auto-falls back to
 *   `predictions` only when `fallback=1` is passed and no official date exists)
 * - `?aspect=portrait|og` (default `portrait` 1080x1350 for Telegram/Facebook;
 *   `og` 1200x630 for social link previews)
 * - `?date=YYYY-MM-DD` (optional specific history date for official changes)
 * - `?download=1` (adds `Content-Disposition: attachment`)
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const rawLocale = sp.get("locale") ?? "ar";
  const locale: Locale = isLocale(rawLocale) ? rawLocale : "ar";

  const rawMode = sp.get("mode");
  let mode: PriceCardMode =
    rawMode === "predictions" ? "predictions" : "official";
  const aspect: PriceCardAspect =
    sp.get("aspect") === "og" ? "og" : "portrait";
  const requestedDate = sp.get("date")?.trim() || null;
  const allowFallback = sp.get("fallback") === "1";
  const isDownload = sp.get("download") === "1";

  try {
    const { board } = await loadPriceChangesBoard();
    const playerById = new Map(board.players.map((p) => [p.id, p]));

    let risers: PriceCardPlayerRow[] = [];
    let fallers: PriceCardPlayerRow[] = [];
    let dateLabel = new Date().toISOString().slice(0, 10);

    if (mode === "official") {
      const targetDate = requestedDate ?? board.historyDates[0] ?? null;
      if (targetDate) {
        dateLabel = targetDate;
        const events = board.historyEvents.filter(
          (e) => e.changeDate === targetDate
        );
        for (const ev of events) {
          const p = playerById.get(ev.playerId);
          if (!p) continue;
          const row: PriceCardPlayerRow = {
            id: p.id,
            code: p.code,
            webName: p.webName,
            teamCode: p.teamCode,
            teamShort: p.teamShort,
            positionShort: p.positionShort,
            oldCost: ev.oldCost,
            newCost: ev.newCost,
            delta: ev.delta,
            selectedByPercent: p.selectedByPercent,
          };
          if (ev.delta > 0) risers.push(row);
          else if (ev.delta < 0) fallers.push(row);
        }
        risers.sort(
          (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
        );
        fallers.sort(
          (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
        );
      }

      // If official table is still empty today and this is an OG preview or
      // fallback preview, show current GW official movers or predictions
      if (risers.length === 0 && fallers.length === 0) {
        const gwMovers = board.players.filter((p) => p.costChangeEvent !== 0);
        if (gwMovers.length > 0 && !requestedDate) {
          for (const p of gwMovers) {
            const row: PriceCardPlayerRow = {
              id: p.id,
              code: p.code,
              webName: p.webName,
              teamCode: p.teamCode,
              teamShort: p.teamShort,
              positionShort: p.positionShort,
              oldCost: p.nowCost - p.costChangeEvent,
              newCost: p.nowCost,
              delta: p.costChangeEvent,
              selectedByPercent: p.selectedByPercent,
            };
            if (p.costChangeEvent > 0) risers.push(row);
            else fallers.push(row);
          }
          risers.sort(
            (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
          );
          fallers.sort(
            (a, b) => (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
          );
        } else if (allowFallback) {
          mode = "predictions";
        }
      }
    }

    if (mode === "predictions") {
      dateLabel = board.nextDeadlineIso.slice(0, 10);
      risers = board.players
        .filter((p) => !p.lockedUntilIso && p.priceChangePercent > 0)
        .sort((a, b) => b.priceChangePercent - a.priceChangePercent)
        .slice(0, 10)
        .map((p) => ({
          id: p.id,
          code: p.code,
          webName: p.webName,
          teamCode: p.teamCode,
          teamShort: p.teamShort,
          positionShort: p.positionShort,
          oldCost: p.nowCost,
          newCost: p.nowCost,
          delta: 1,
          priceChangePercent: p.priceChangePercent,
          selectedByPercent: p.selectedByPercent,
        }));

      fallers = board.players
        .filter((p) => !p.lockedUntilIso && p.priceChangePercent < 0)
        .sort((a, b) => a.priceChangePercent - b.priceChangePercent)
        .slice(0, 10)
        .map((p) => ({
          id: p.id,
          code: p.code,
          webName: p.webName,
          teamCode: p.teamCode,
          teamShort: p.teamShort,
          positionShort: p.positionShort,
          oldCost: p.nowCost,
          newCost: p.nowCost,
          delta: -1,
          priceChangePercent: p.priceChangePercent,
          selectedByPercent: p.selectedByPercent,
        }));
    }

    const imgResponse = await renderPriceChangesCardResponse({
      locale,
      mode,
      aspect,
      gameweekId: board.activeGw,
      dateLabel,
      risers,
      fallers,
    });

    const bytes = await imgResponse.arrayBuffer();
    const filename = `doctorfpl-prices-${mode}-${locale}-${dateLabel}.png`;

    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": isDownload
          ? "no-store"
          : "public, s-maxage=300, stale-while-revalidate=600",
        ...(isDownload
          ? {
              "content-disposition": `attachment; filename="${filename}"`,
            }
          : {}),
      },
    });
  } catch (error) {
    console.error("[price-card] PNG generation failed:", error);
    return NextResponse.json(
      { ok: false, error: "card_generation_failed" },
      { status: 500 }
    );
  }
}
