"use client";

import { useMemo, useState } from "react";
import {
  CalendarClock,
  Check,
  Flame,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  AdminXminsOverridesCard,
  type AdminXminsOverrideDto,
} from "@/components/admin/admin-xmins-overrides-card";
import { TeamBadge } from "@/components/team-badge";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { OptimizerHealthResponse } from "@/lib/optimizer-types";
import type {
  MatchContextEntry,
  MatchContextTag,
  PlayerAvailabilityOverrideEntry,
  PlayerAvailabilityOverrideStatus,
  ProjectedSpecialGwEntry,
  ProjectedSpecialGwKind,
} from "@/lib/planner-intel-types";
import { normalizeSearchToken } from "@/lib/player-names";
import { cn } from "@/lib/utils";

export type AdminIntelPlayerOption = {
  id: number;
  webName: string;
  webNameAr: string | null;
  teamId: number;
  teamShort: string;
  teamCode: number;
  positionShort: string;
  status: string;
};

export type AdminIntelTeamOption = {
  id: number;
  code: number;
  shortName: string;
  name: string;
};

const OVERRIDE_STATUSES: ReadonlyArray<PlayerAvailabilityOverrideStatus> = [
  "ruled_out",
  "doubt_50",
  "limited_mins",
  "european_rest",
  "confirmed_fit",
];

const PROJECTED_KINDS: ReadonlyArray<ProjectedSpecialGwKind> = [
  "dgw",
  "bgw",
  "mixed",
];

const MATCH_CONTEXT_TAGS: ReadonlyArray<MatchContextTag> = [
  "heavy_favorite",
  "high_scoring_game",
  "tight_low_scoring",
  "european_sandwich",
  "must_win_motivation",
  "rotated_dead_rubber",
];

export function AdminPlannerIntelPanel({
  openGwId,
  players,
  teams,
  initialOverrides,
  initialProjected,
  initialMatchContexts,
  initialXminsOverrides = [],
  initialOptimizerHealth = null,
}: {
  openGwId: number;
  players: AdminIntelPlayerOption[];
  teams: AdminIntelTeamOption[];
  initialOverrides: PlayerAvailabilityOverrideEntry[];
  initialProjected: ProjectedSpecialGwEntry[];
  initialMatchContexts: MatchContextEntry[];
  initialXminsOverrides?: AdminXminsOverrideDto[];
  initialOptimizerHealth?: OptimizerHealthResponse | null;
}) {
  const copy = getDictionary("ar").admin.plannerIntel;

  const [overrides, setOverrides] =
    useState<PlayerAvailabilityOverrideEntry[]>(initialOverrides);
  const [projected, setProjected] =
    useState<ProjectedSpecialGwEntry[]>(initialProjected);
  const [matchContexts, setMatchContexts] =
    useState<MatchContextEntry[]>(initialMatchContexts);

  // Match context form state
  const [ctxTeamId, setCtxTeamId] = useState<number>(teams[0]?.id ?? 1);
  const [ctxGwId, setCtxGwId] = useState<number>(openGwId);
  const [ctxTag, setCtxTag] = useState<MatchContextTag>("european_sandwich");
  const [ctxNoteAr, setCtxNoteAr] = useState("");

  // Override form state
  const [playerQuery, setPlayerQuery] = useState("");
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);
  const [overrideGwId, setOverrideGwId] = useState<number>(openGwId);
  const [overrideStatus, setOverrideStatus] =
    useState<PlayerAvailabilityOverrideStatus>("ruled_out");
  const [overrideNoteAr, setOverrideNoteAr] = useState("");
  const [overrideNoteEn, setOverrideNoteEn] = useState("");

  // Projected schedule form state
  const [projGwId, setProjGwId] = useState<number>(Math.min(38, openGwId + 2));
  const [projKind, setProjKind] = useState<ProjectedSpecialGwKind>("dgw");
  const [projProb, setProjProb] = useState<number>(65);
  const [projTeamIds, setProjTeamIds] = useState<number[]>([]);
  const [projNoteAr, setProjNoteAr] = useState("");
  const [projNoteEn, setProjNoteEn] = useState("");

  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPreview, setAiPreview] = useState<{
    modelUsed: string;
    pressersScanned: number;
    items: Array<{
      playerId: number;
      webName: string;
      teamShort: string;
      gwId: number;
      status: PlayerAvailabilityOverrideStatus;
      noteAr: string;
      noteEn: string;
    }>;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );
  const teamById = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams]
  );

  const filteredPlayers = useMemo(() => {
    const q = normalizeSearchToken(playerQuery);
    if (!q) return players.slice(0, 10);
    return players
      .filter((p) => {
        const hay = normalizeSearchToken(
          `${p.webName} ${p.webNameAr ?? ""} ${p.teamShort}`
        );
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [playerQuery, players]);

  const upcomingGwOptions = useMemo(() => {
    const list: number[] = [];
    for (let g = openGwId; g <= 38; g += 1) {
      list.push(g);
    }
    return list;
  }, [openGwId]);

  const statusLabel = (s: PlayerAvailabilityOverrideStatus): string => {
    switch (s) {
      case "ruled_out":
        return copy.statusRuledOut;
      case "doubt_50":
        return copy.statusDoubt50;
      case "limited_mins":
        return copy.statusLimitedMins;
      case "european_rest":
        return copy.statusEuropeanRest;
      case "confirmed_fit":
        return copy.statusConfirmedFit;
    }
  };

  const kindLabel = (k: ProjectedSpecialGwKind): string => {
    switch (k) {
      case "dgw":
        return copy.kindDgw;
      case "bgw":
        return copy.kindBgw;
      case "mixed":
        return copy.kindMixed;
    }
  };

  const matchTagLabel = (t: MatchContextTag): string => {
    switch (t) {
      case "heavy_favorite":
        return copy.tagHeavyFavorite;
      case "high_scoring_game":
        return copy.tagHighScoring;
      case "tight_low_scoring":
        return copy.tagTightLow;
      case "european_sandwich":
        return copy.tagEuropeanSandwich;
      case "must_win_motivation":
        return copy.tagMustWin;
      case "rotated_dead_rubber":
        return copy.tagDeadRubber;
    }
  };

  async function postIntelAction(payload: Record<string, unknown>) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/planner-intel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        availabilityOverrides?: PlayerAvailabilityOverrideEntry[];
        projectedSchedule?: ProjectedSpecialGwEntry[];
        matchContexts?: MatchContextEntry[];
      };
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, message: copy.errorToast });
        return false;
      }
      if (data.availabilityOverrides) {
        setOverrides(data.availabilityOverrides);
      }
      if (data.projectedSchedule) {
        setProjected(data.projectedSchedule);
      }
      if (data.matchContexts) {
        setMatchContexts(data.matchContexts);
      }
      setFeedback({ ok: true, message: copy.savedToast });
      return true;
    } catch {
      setFeedback({ ok: false, message: copy.errorToast });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const handleSaveMatchContext = async () => {
    const ok = await postIntelAction({
      action: "upsert_match_context",
      teamId: ctxTeamId,
      gwId: ctxGwId,
      tag: ctxTag,
      noteAr: ctxNoteAr,
    });
    if (ok) {
      setCtxNoteAr("");
    }
  };

  const handleSaveOverride = async () => {
    if (!selectedPlayerId) return;
    const ok = await postIntelAction({
      action: "upsert_override",
      playerId: selectedPlayerId,
      gwId: overrideGwId,
      status: overrideStatus,
      noteAr: overrideNoteAr,
      noteEn: overrideNoteEn,
    });
    if (ok) {
      setOverrideNoteAr("");
      setOverrideNoteEn("");
    }
  };

  const handleAnalyzePressWithAi = async () => {
    setAiBusy(true);
    setFeedback(null);
    setAiPreview(null);
    try {
      const res = await fetch("/api/admin/planner-intel/analyze-press", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "analyze", gwId: overrideGwId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        pressersScanned?: number;
        modelUsed?: string | null;
        extracted?: Array<{
          playerId: number;
          webName: string;
          teamShort: string;
          gwId: number;
          status: PlayerAvailabilityOverrideStatus;
          noteAr: string;
          noteEn: string;
        }>;
      };
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, message: copy.errorToast });
        return;
      }
      if ((data.pressersScanned ?? 0) === 0) {
        setFeedback({
          ok: false,
          message: format(copy.aiPressNoPressers, { gw: overrideGwId }),
        });
        return;
      }
      const items = data.extracted ?? [];
      if (items.length === 0) {
        setFeedback({ ok: true, message: copy.aiPressEmptyResult });
        return;
      }
      setAiPreview({
        modelUsed: data.modelUsed ?? "gemini-3-flash-preview",
        pressersScanned: data.pressersScanned ?? 0,
        items,
      });
    } catch {
      setFeedback({ ok: false, message: copy.errorToast });
    } finally {
      setAiBusy(false);
    }
  };

  const handleApplyAiPressBatch = async () => {
    if (!aiPreview || aiPreview.items.length === 0) return;
    setAiBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/planner-intel/analyze-press", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "apply_batch", items: aiPreview.items }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        appliedCount?: number;
        availabilityOverrides?: PlayerAvailabilityOverrideEntry[];
      };
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, message: copy.errorToast });
        return;
      }
      if (data.availabilityOverrides) {
        setOverrides(data.availabilityOverrides);
      }
      setFeedback({
        ok: true,
        message: format(copy.aiPressAppliedToast, {
          count: data.appliedCount ?? aiPreview.items.length,
        }),
      });
      setAiPreview(null);
    } catch {
      setFeedback({ ok: false, message: copy.errorToast });
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveProjected = async () => {
    const ok = await postIntelAction({
      action: "upsert_projected",
      gwId: projGwId,
      kind: projKind,
      probabilityPct: projProb,
      teamIds: projTeamIds,
      noteAr: projNoteAr,
      noteEn: projNoteEn,
    });
    if (ok) {
      setProjNoteAr("");
      setProjNoteEn("");
    }
  };

  const toggleProjTeam = (tid: number) => {
    setProjTeamIds((prev) =>
      prev.includes(tid) ? prev.filter((id) => id !== tid) : [...prev, tid]
    );
  };

  const selectedPlayer = selectedPlayerId
    ? (playerById.get(selectedPlayerId) ?? null)
    : null;

  return (
    <div className="space-y-6 py-6">
      {/* Page Header */}
      <header className="rounded-2xl bg-navy p-5 text-white shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pitch/15 text-pitch">
            <CalendarClock aria-hidden="true" className="size-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-heading text-xl font-extrabold text-white">
              {copy.title}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-white/75">
              {copy.subtitle}
            </p>
          </div>
        </div>

        {feedback ? (
          <div
            className={cn(
              "mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold",
              feedback.ok
                ? "bg-pitch/20 text-pitch"
                : "bg-danger/25 text-white"
            )}
          >
            {feedback.ok ? (
              <Check aria-hidden="true" className="size-4 shrink-0" />
            ) : (
              <ShieldAlert aria-hidden="true" className="size-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        ) : null}
      </header>

      {/* Dedicated Python HiGHS Optimizer `player_xmins_overrides` & Recompute Control */}
      <AdminXminsOverridesCard
        openGwId={openGwId}
        players={players}
        initialOverrides={initialXminsOverrides}
        initialHealth={initialOptimizerHealth}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* SECTION 1: Press Conference Availability Overrides */}
        <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs">
          <div>
            <h2 className="flex items-center gap-2 font-sans text-base font-extrabold text-navy">
              <Zap aria-hidden="true" className="size-4 text-pitch-strong" />
              <span>{copy.overridesTabTitle}</span>
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {copy.overridesTabDesc}
            </p>
          </div>

          {/* Batched Gemini 2.5 Pro Press Conference Extractor */}
          <div className="space-y-2.5 rounded-xl border border-navy/15 bg-canvas p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-navy">
                  <Sparkles aria-hidden="true" className="size-3.5 text-pitch-strong" />
                  <span>{copy.aiPressTitle}</span>
                </h3>
                <p className="mt-0.5 text-micro leading-relaxed text-muted-foreground">
                  {copy.aiPressDesc}
                </p>
              </div>
              <button
                type="button"
                disabled={aiBusy || busy}
                onClick={() => void handleAnalyzePressWithAi()}
                className="btn-tactile-navy inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold text-white transition-all disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Sparkles aria-hidden="true" className="size-3.5 text-pitch" />
                <span>
                  {aiBusy
                    ? copy.aiPressRunningCta
                    : format(copy.aiPressRunCta, { gw: overrideGwId })}
                </span>
              </button>
            </div>

            {aiPreview ? (
              <div className="space-y-2 border-t border-border pt-2.5">
                <p className="text-micro font-extrabold text-navy">
                  {format(copy.aiPressFoundSummary, {
                    count: aiPreview.items.length,
                    clubs: aiPreview.pressersScanned,
                    model: aiPreview.modelUsed,
                  })}
                </p>
                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {aiPreview.items.map((item) => (
                    <div
                      key={`ai-${item.playerId}-${item.gwId}`}
                      className="flex items-start justify-between gap-2 rounded-lg border border-border bg-white px-2.5 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <bdi dir="ltr" className="text-xs font-extrabold text-navy">
                            {`${item.webName} (${item.teamShort})`}
                          </bdi>
                          <span className="rounded-full bg-gold/25 px-2 py-0.5 text-micro font-extrabold text-navy">
                            {statusLabel(item.status)}
                          </span>
                        </div>
                        {item.noteAr ? (
                          <p className="mt-0.5 text-micro font-semibold text-muted-foreground">
                            {item.noteAr}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        aria-label={copy.aiPressDismissCta}
                        onClick={() =>
                          setAiPreview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  items: prev.items.filter(
                                    (x) => x.playerId !== item.playerId
                                  ),
                                }
                              : null
                          )
                        }
                        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-navy"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={aiBusy || aiPreview.items.length === 0}
                    onClick={() => void handleApplyAiPressBatch()}
                    className="btn-tactile-pitch inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Check aria-hidden="true" className="size-3.5" />
                    <span>
                      {format(copy.aiPressApplyAllCta, {
                        count: aiPreview.items.length,
                      })}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiPreview(null)}
                    className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-border bg-white px-3 text-xs font-bold text-navy hover:bg-muted"
                  >
                    {copy.aiPressDismissCta}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            {/* Search & Pick Player */}
            <div>
              <label className="mb-1 block text-xs font-extrabold text-navy">
                {copy.playerSearchLabel}
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="text"
                  value={playerQuery}
                  onChange={(e) => setPlayerQuery(e.target.value)}
                  placeholder={copy.playerSearchPlaceholder}
                  className="h-10 w-full rounded-xl border border-border bg-canvas ps-9 pe-3 text-xs font-semibold text-navy focus-visible:ring-2 focus-visible:ring-pitch-strong focus-visible:outline-none"
                />
              </div>
              <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {filteredPlayers.map((p) => {
                  const active = selectedPlayerId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPlayerId(p.id)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-micro font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-pitch"
                          : "border-border bg-canvas text-navy hover:bg-muted"
                      )}
                    >
                      <TeamBadge
                        code={p.teamCode}
                        shortName={p.teamShort}
                        className="size-3.5 shrink-0"
                      />
                      <bdi dir="ltr">{p.webName}</bdi>
                      <span className="opacity-65">{p.teamShort}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* GW + Status Pills */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-extrabold text-navy">
                  {copy.gwLabel}
                </label>
                <select
                  value={overrideGwId}
                  onChange={(e) => setOverrideGwId(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy"
                >
                  {upcomingGwOptions.map((g) => (
                    <option key={g} value={g}>
                      {format(copy.gwOption, { gw: g })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <span className="mb-1 block text-xs font-extrabold text-navy">
                  {copy.statusLabel}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {OVERRIDE_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setOverrideStatus(st)}
                      className={cn(
                        "cursor-pointer rounded-lg border px-2.5 py-1.5 text-micro font-extrabold transition-colors",
                        overrideStatus === st
                          ? "border-navy bg-navy text-pitch"
                          : "border-border bg-canvas text-navy hover:bg-muted"
                      )}
                    >
                      {statusLabel(st)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Optional Notes */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={overrideNoteAr}
                onChange={(e) => setOverrideNoteAr(e.target.value)}
                placeholder={copy.noteArLabel}
                className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-navy"
              />
              <input
                type="text"
                dir="ltr"
                value={overrideNoteEn}
                onChange={(e) => setOverrideNoteEn(e.target.value)}
                placeholder={copy.noteEnLabel}
                className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-navy"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || !selectedPlayer}
                onClick={() => void handleSaveOverride()}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-pitch px-4 text-xs font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Check aria-hidden="true" className="size-4" />
                <span>{busy ? copy.savingCta : copy.saveOverrideCta}</span>
              </button>

              {overrides.some((o) => o.gwId < openGwId) ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void postIntelAction({ action: "clear_expired", openGwId })
                  }
                  className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy hover:bg-muted"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  <span>{copy.clearExpiredCta}</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Active Overrides List */}
          <div className="border-t border-border pt-4">
            <h3 className="text-xs font-extrabold text-navy">
              {format(copy.activeOverridesHeading, { count: overrides.length })}
            </h3>
            {overrides.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {copy.noOverridesEmpty}
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {overrides.map((ov) => {
                  const p = playerById.get(ov.playerId);
                  return (
                    <div
                      key={`${ov.playerId}-${ov.gwId}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="rounded-md bg-navy px-1.5 py-0.5 text-micro font-extrabold text-white tabular-nums">
                          {format(copy.gwOption, { gw: ov.gwId })}
                        </span>
                        <bdi
                          dir="ltr"
                          className="truncate text-xs font-extrabold text-navy"
                        >
                          {p ? `${p.webName} (${p.teamShort})` : String(ov.playerId)}
                        </bdi>
                        <span className="rounded-full bg-gold/25 px-2 py-0.5 text-micro font-extrabold text-navy">
                          {statusLabel(ov.status)}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void postIntelAction({
                            action: "delete_override",
                            playerId: ov.playerId,
                            gwId: ov.gwId,
                          })
                        }
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-destructive/12 px-2 py-1 text-micro font-extrabold text-destructive hover:bg-destructive/20"
                      >
                        <Trash2 aria-hidden="true" className="size-3" />
                        <span>{copy.deleteCta}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* SECTION 2: Projected DGW / BGW Calendar */}
        <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs">
          <div>
            <h2 className="flex items-center gap-2 font-sans text-base font-extrabold text-navy">
              <CalendarClock
                aria-hidden="true"
                className="size-4 text-gold-strong"
              />
              <span>{copy.projectedTabTitle}</span>
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {copy.projectedTabDesc}
            </p>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-extrabold text-navy">
                  {copy.gwLabel}
                </label>
                <select
                  value={projGwId}
                  onChange={(e) => setProjGwId(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy"
                >
                  {upcomingGwOptions.map((g) => (
                    <option key={g} value={g}>
                      {format(copy.gwOption, { gw: g })}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-extrabold text-navy">
                  {copy.kindLabel}
                </label>
                <select
                  value={projKind}
                  onChange={(e) =>
                    setProjKind(e.target.value as ProjectedSpecialGwKind)
                  }
                  className="h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy"
                >
                  {PROJECTED_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {kindLabel(k)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-extrabold text-navy">
                  {copy.probLabel}
                </label>
                <div className="flex h-10 items-center gap-2 rounded-xl border border-border bg-canvas px-3">
                  <input
                    type="range"
                    min={20}
                    max={95}
                    step={5}
                    value={projProb}
                    onChange={(e) => setProjProb(Number(e.target.value))}
                    className="w-full accent-navy"
                  />
                  <span className="w-9 text-end text-xs font-extrabold text-navy tabular-nums">
                    {format(copy.probValue, { pct: projProb })}
                  </span>
                </div>
              </div>
            </div>

            {/* Club Multi-Select */}
            <div>
              <span className="mb-1 block text-xs font-extrabold text-navy">
                {format(copy.clubsLabel, { count: projTeamIds.length })}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {teams.map((t) => {
                  const active = projTeamIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleProjTeam(t.id)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-micro font-extrabold transition-colors",
                        active
                          ? "border-navy bg-navy text-pitch"
                          : "border-border bg-canvas text-navy hover:bg-muted"
                      )}
                    >
                      <TeamBadge
                        code={t.code}
                        shortName={t.shortName}
                        className="size-3.5 shrink-0"
                      />
                      <bdi dir="ltr">{t.shortName}</bdi>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Advisory Notes */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={projNoteAr}
                onChange={(e) => setProjNoteAr(e.target.value)}
                placeholder={copy.noteArLabel}
                className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-navy"
              />
              <input
                type="text"
                dir="ltr"
                value={projNoteEn}
                onChange={(e) => setProjNoteEn(e.target.value)}
                placeholder={copy.noteEnLabel}
                className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-navy"
              />
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveProjected()}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-navy px-4 text-xs font-extrabold text-pitch transition-colors hover:bg-navy-light disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check aria-hidden="true" className="size-4" />
              <span>{busy ? copy.savingCta : copy.saveProjectedCta}</span>
            </button>
          </div>

          {/* Active Projected Windows List */}
          <div className="border-t border-border pt-4">
            <h3 className="text-xs font-extrabold text-navy">
              {format(copy.activeProjectedHeading, { count: projected.length })}
            </h3>
            {projected.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {copy.noProjectedEmpty}
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {projected.map((item) => (
                  <div
                    key={item.gwId}
                    className="flex items-start justify-between gap-2 rounded-xl border border-dashed border-gold-strong/45 bg-gold/8 px-3 py-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-navy px-1.5 py-0.5 text-micro font-extrabold text-white tabular-nums">
                          {format(copy.gwOption, { gw: item.gwId })}
                        </span>
                        <span className="text-xs font-extrabold text-navy">
                          {kindLabel(item.kind)}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-micro font-extrabold text-gold-strong tabular-nums">
                          {format(copy.probValue, { pct: item.probabilityPct })}
                        </span>
                      </div>
                      {item.teamIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {item.teamIds.map((tid) => {
                            const t = teamById.get(tid);
                            if (!t) return null;
                            return (
                              <span
                                key={`${item.gwId}-${tid}`}
                                className="rounded-md bg-white/85 px-1.5 py-0.5 text-micro font-bold text-navy"
                              >
                                {t.shortName}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                      {item.noteAr ? (
                        <p className="text-micro font-semibold text-slate-700">
                          {item.noteAr}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void postIntelAction({
                          action: "delete_projected",
                          gwId: item.gwId,
                        })
                      }
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-destructive/12 px-2 py-1 text-micro font-extrabold text-destructive hover:bg-destructive/20"
                    >
                      <Trash2 aria-hidden="true" className="size-3" />
                      <span>{copy.deleteCta}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* SECTION 3: Optional Match Context & Market Calibration */}
      <section className="space-y-4 rounded-2xl border border-border bg-white p-5 shadow-xs">
        <div>
          <h2 className="flex items-center gap-2 font-sans text-base font-extrabold text-navy">
            <Flame aria-hidden="true" className="size-4 text-pitch-strong" />
            <span>{copy.matchCtxTitle}</span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {copy.matchCtxDesc}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-extrabold text-navy">
              {copy.matchCtxClubLabel}
            </label>
            <select
              value={ctxTeamId}
              onChange={(e) => setCtxTeamId(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.shortName} — {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold text-navy">
              {copy.gwLabel}
            </label>
            <select
              value={ctxGwId}
              onChange={(e) => setCtxGwId(Number(e.target.value))}
              className="h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy"
            >
              {upcomingGwOptions.map((g) => (
                <option key={g} value={g}>
                  {format(copy.gwOption, { gw: g })}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-extrabold text-navy">
              {copy.matchCtxTagLabel}
            </label>
            <select
              value={ctxTag}
              onChange={(e) => setCtxTag(e.target.value as MatchContextTag)}
              className="h-10 w-full rounded-xl border border-border bg-canvas px-3 text-xs font-bold text-navy"
            >
              {MATCH_CONTEXT_TAGS.map((tag) => (
                <option key={tag} value={tag}>
                  {matchTagLabel(tag)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={ctxNoteAr}
            onChange={(e) => setCtxNoteAr(e.target.value)}
            placeholder={copy.noteArLabel}
            className="h-10 min-w-56 flex-1 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-navy"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveMatchContext()}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-navy px-4 text-xs font-extrabold text-pitch transition-colors hover:bg-navy-light disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Check aria-hidden="true" className="size-4" />
            <span>{busy ? copy.savingCta : copy.matchCtxSaveCta}</span>
          </button>
        </div>

        <div className="border-t border-border pt-4">
          <h3 className="text-xs font-extrabold text-navy">
            {format(copy.matchCtxActiveHeading, {
              count: matchContexts.length,
            })}
          </h3>
          {matchContexts.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {copy.matchCtxEmpty}
            </p>
          ) : (
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
              {matchContexts.map((mc) => {
                const t = teamById.get(mc.teamId);
                return (
                  <div
                    key={`${mc.teamId}-${mc.gwId}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="rounded-md bg-navy px-1.5 py-0.5 text-micro font-extrabold text-white tabular-nums">
                        {format(copy.gwOption, { gw: mc.gwId })}
                      </span>
                      {t ? (
                        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-navy">
                          <TeamBadge
                            code={t.code}
                            shortName={t.shortName}
                            className="size-3.5 shrink-0"
                          />
                          <bdi dir="ltr">{t.shortName}</bdi>
                        </span>
                      ) : null}
                      <span className="rounded-full bg-pitch-soft px-2 py-0.5 text-micro font-extrabold text-pitch-strong">
                        {matchTagLabel(mc.tag)}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void postIntelAction({
                          action: "delete_match_context",
                          teamId: mc.teamId,
                          gwId: mc.gwId,
                        })
                      }
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-destructive/12 px-2 py-1 text-micro font-extrabold text-destructive hover:bg-destructive/20"
                    >
                      <Trash2 aria-hidden="true" className="size-3" />
                      <span>{copy.deleteCta}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
