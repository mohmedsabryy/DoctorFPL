"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Clock,
  Cpu,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import type { AdminIntelPlayerOption } from "@/components/admin/admin-planner-intel-panel";
import { TeamBadge } from "@/components/team-badge";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  OptimizerHealthResponse,
  OptimizerRotationRisk,
} from "@/lib/optimizer-types";
import { normalizeSearchToken } from "@/lib/player-names";
import { cn } from "@/lib/utils";

export type AdminXminsOverrideDto = {
  id: string;
  playerId: number;
  gameweekId: number | null;
  overrideXmins: number | null;
  rotationFlag: OptimizerRotationRisk | null;
  doctorNote: string | null;
  updatedBy: string | null;
  updatedAt: string;
};

const ROT_OPTIONS: ReadonlyArray<OptimizerRotationRisk> = [
  "low",
  "medium",
  "high",
];

export function AdminXminsOverridesCard({
  openGwId,
  players,
  initialOverrides,
  initialHealth,
}: {
  openGwId: number;
  players: AdminIntelPlayerOption[];
  initialOverrides: AdminXminsOverrideDto[];
  initialHealth: OptimizerHealthResponse | null;
}) {
  const copy = getDictionary("ar").admin.plannerIntel;
  const xcopy = copy.xmins;

  const [rows, setRows] = useState<AdminXminsOverrideDto[]>(initialOverrides);
  const [health, setHealth] = useState<OptimizerHealthResponse | null>(
    initialHealth
  );

  const [query, setQuery] = useState("");
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [gwId, setGwId] = useState<number | "">(openGwId);
  const [xmins, setXmins] = useState<string>("0");
  const [rotFlag, setRotFlag] = useState<OptimizerRotationRisk>("high");
  const [note, setNote] = useState("");

  const [busy, setBusy] = useState(false);
  const [recomputing, setRecomputing] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const playerById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );

  const searchMatches = useMemo(() => {
    const q = normalizeSearchToken(query);
    if (!q) return players.slice(0, 8);
    return players
      .filter((p) =>
        normalizeSearchToken(
          `${p.webName} ${p.webNameAr ?? ""} ${p.teamShort}`
        ).includes(q)
      )
      .slice(0, 10);
  }, [players, query]);

  const selectedPlayer = selectedPid
    ? (playerById.get(selectedPid) ?? null)
    : null;

  const rotLabel = (r: OptimizerRotationRisk) =>
    r === "low" ? xcopy.rotLow : r === "medium" ? xcopy.rotMedium : xcopy.rotHigh;

  const handleSave = async () => {
    if (!selectedPid) return;
    setBusy(true);
    setToast(null);
    const parsedMins =
      xmins.trim() === ""
        ? null
        : Math.max(0, Math.min(90, Math.round(Number(xmins))));
    try {
      const res = await fetch("/api/admin/planner-intel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "upsert_xmins_override",
          playerId: selectedPid,
          gameweekId: gwId === "" ? null : Number(gwId),
          overrideXmins: Number.isFinite(parsedMins) ? parsedMins : null,
          rotationFlag: rotFlag,
          doctorNote: note.trim() || null,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        xminsOverrides?: AdminXminsOverrideDto[];
        health?: OptimizerHealthResponse | null;
      };
      if (!res.ok || !data.ok) {
        setToast({ ok: false, msg: copy.errorToast });
        return;
      }
      if (data.xminsOverrides) setRows(data.xminsOverrides);
      if (data.health !== undefined) setHealth(data.health);
      setNote("");
      setSelectedPid(null);
      setQuery("");
      setToast({ ok: true, msg: copy.savedToast });
    } catch {
      setToast({ ok: false, msg: copy.errorToast });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (playerId: number) => {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/admin/planner-intel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "delete_xmins_override",
          playerId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        xminsOverrides?: AdminXminsOverrideDto[];
        health?: OptimizerHealthResponse | null;
      };
      if (!res.ok || !data.ok) {
        setToast({ ok: false, msg: copy.errorToast });
        return;
      }
      if (data.xminsOverrides) setRows(data.xminsOverrides);
      if (data.health !== undefined) setHealth(data.health);
      setToast({ ok: true, msg: copy.savedToast });
    } catch {
      setToast({ ok: false, msg: copy.errorToast });
    } finally {
      setBusy(false);
    }
  };

  const handleRecompute = async () => {
    setRecomputing(true);
    setToast(null);
    try {
      const res = await fetch("/api/admin/planner-intel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "recompute_xpts" }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        dataVersion?: string;
        playersCount?: number;
        health?: OptimizerHealthResponse | null;
      };
      if (!res.ok || !data.ok) {
        setToast({ ok: false, msg: xcopy.recomputeErrorToast });
        return;
      }
      if (data.health !== undefined) setHealth(data.health);
      setToast({
        ok: true,
        msg: format(xcopy.recomputeSuccessToast, {
          version: data.dataVersion ?? data.health?.data_version ?? "",
          players: data.playersCount ?? data.health?.players_loaded ?? 689,
        }),
      });
    } catch {
      setToast({ ok: false, msg: xcopy.recomputeErrorToast });
    } finally {
      setRecomputing(false);
    }
  };

  const gwRange = health?.horizon_gws?.length
    ? `${health.horizon_gws[0]}–${health.horizon_gws[health.horizon_gws.length - 1]}`
    : `${openGwId}–${Math.min(38, openGwId + 5)}`;

  const isHealthOnline = Boolean(
    health && health.status === "ok" && health.players_loaded > 0 && health.data_version
  );

  return (
    <section className="rounded-2xl border border-pitch-strong/30 bg-card p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-navy text-pitch">
            <Cpu aria-hidden="true" className="size-5" />
          </div>
          <div>
            <h2 className="font-heading text-base font-extrabold text-navy">
              {xcopy.sectionTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {xcopy.sectionDesc}
            </p>
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-border bg-slate-50 px-2.5 py-0.5 text-micro font-extrabold text-navy">
              <span
                className={cn(
                  "size-2 rounded-full",
                  isHealthOnline ? "bg-pitch-strong" : "bg-danger"
                )}
              />
              <span>
                {isHealthOnline && health
                  ? format(xcopy.statusOnline, {
                      version: health.data_version ?? "",
                      players: health.players_loaded,
                      gws: gwRange,
                    })
                  : xcopy.statusOffline}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={recomputing}
          onClick={handleRecompute}
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl bg-navy px-4 py-2 text-xs font-extrabold text-pitch shadow-xs transition-colors hover:bg-navy-light disabled:opacity-60"
        >
          <RefreshCw
            aria-hidden="true"
            className={cn("size-4", recomputing && "animate-spin")}
          />
          <span>
            {recomputing ? xcopy.recomputingCta : xcopy.recomputeCta}
          </span>
        </button>
      </div>

      {toast ? (
        <div
          className={cn(
            "mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-extrabold",
            toast.ok
              ? "bg-pitch/15 text-navy"
              : "bg-danger/15 text-danger"
          )}
        >
          {toast.ok ? (
            <Check aria-hidden="true" className="size-4 text-pitch-strong" />
          ) : (
            <ShieldAlert aria-hidden="true" className="size-4" />
          )}
          <span>{toast.msg}</span>
        </div>
      ) : null}

      {/* Form Grid */}
      <div className="mt-4 grid gap-3 rounded-xl border border-border bg-slate-50/70 p-3.5 md:grid-cols-2">
        {/* Player Picker */}
        <div>
          <label className="block text-xs font-extrabold text-navy">
            {copy.playerSearchLabel}
          </label>
          {selectedPlayer ? (
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/40 bg-white px-3 py-2">
              <div className="flex items-center gap-2 text-xs font-extrabold text-navy">
                <TeamBadge
                  code={selectedPlayer.teamCode}
                  shortName={selectedPlayer.teamShort}
                  className="size-4"
                />
                <span>
                  {selectedPlayer.webNameAr || selectedPlayer.webName} (
                  {selectedPlayer.teamShort})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPid(null)}
                className="cursor-pointer p-1 text-muted-foreground hover:text-navy"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : (
            <div className="mt-1.5 space-y-1.5">
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={copy.playerSearchPlaceholder}
                  className="min-h-9 w-full rounded-xl border border-border bg-white ps-9 pe-3 text-xs font-medium text-navy focus:border-navy focus:outline-none"
                />
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-border bg-white p-1.5">
                {searchMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPid(p.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-start text-xs font-bold text-navy hover:bg-slate-100"
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <TeamBadge
                        code={p.teamCode}
                        shortName={p.teamShort}
                        className="size-3.5"
                      />
                      <span className="truncate">
                        {p.webNameAr || p.webName}
                      </span>
                    </span>
                    <span className="text-micro font-bold text-muted-foreground">
                      {p.teamShort} · {p.positionShort}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* xMins, Rotation Risk, GW & Doctor Note */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-extrabold text-navy">
                {xcopy.xminsLabel}
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={xmins}
                onChange={(e) => setXmins(e.target.value)}
                className="mt-1 min-h-9 w-full rounded-xl border border-border bg-white px-3 text-xs font-extrabold text-navy tabular-nums focus:border-navy focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold text-navy">
                {copy.gwLabel}
              </label>
              <select
                value={gwId}
                onChange={(e) =>
                  setGwId(e.target.value === "" ? "" : Number(e.target.value))
                }
                className="mt-1 min-h-9 w-full rounded-xl border border-border bg-white px-2.5 text-xs font-bold text-navy focus:border-navy focus:outline-none"
              >
                <option value="">{xcopy.allGwsOption}</option>
                {Array.from({ length: 6 }, (_, i) => openGwId + i)
                  .filter((g) => g <= 38)
                  .map((g) => (
                    <option key={g} value={g}>
                      {format(copy.gwOption, { gw: g })}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-extrabold text-navy">
              {xcopy.rotationLabel}
            </span>
            <div className="mt-1 grid grid-cols-3 gap-1.5">
              {ROT_OPTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRotFlag(r)}
                  className={cn(
                    "min-h-8 cursor-pointer rounded-lg border text-xs font-extrabold transition-colors",
                    rotFlag === r
                      ? "border-navy bg-navy text-pitch"
                      : "border-border bg-white text-navy/75 hover:text-navy"
                  )}
                >
                  {rotLabel(r)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-navy">
              {xcopy.noteLabel}
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={xcopy.notePlaceholder}
              className="mt-1 min-h-9 w-full rounded-xl border border-border bg-white px-3 text-xs font-medium text-navy focus:border-navy focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={!selectedPid || busy}
            onClick={handleSave}
            className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-pitch px-4 py-2 text-xs font-extrabold text-navy shadow-xs hover:brightness-105 disabled:opacity-50"
          >
            <Check aria-hidden="true" className="size-4 stroke-3" />
            <span>{busy ? copy.savingCta : xcopy.saveCta}</span>
          </button>
        </div>
      </div>

      {/* Active Overrides Table */}
      <div className="mt-4">
        <h3 className="text-xs font-extrabold text-navy">
          {format(xcopy.activeHeading, { count: rows.length })}
        </h3>
        {rows.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-border bg-slate-50/50 p-3 text-center text-xs text-muted-foreground">
            {xcopy.emptyState}
          </p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {rows.map((row) => {
              const p = playerById.get(row.playerId);
              return (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-extrabold text-navy">
                      {p ? (
                        <TeamBadge
                          code={p.teamCode}
                          shortName={p.teamShort}
                          className="size-4"
                        />
                      ) : null}
                      <span>
                        {p ? p.webNameAr || p.webName : `#${row.playerId}`}
                      </span>
                      {row.overrideXmins !== null ? (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-navy/8 px-1.5 py-0.5 text-micro font-extrabold text-navy tabular-nums">
                          <Clock aria-hidden="true" className="size-3" />
                          {format(xcopy.minsBadge, { mins: row.overrideXmins })}
                        </span>
                      ) : null}
                      {row.rotationFlag ? (
                        <span
                          className={cn(
                            "rounded-md px-1.5 py-0.5 text-micro font-extrabold",
                            row.rotationFlag === "high"
                              ? "bg-danger/15 text-danger"
                              : row.rotationFlag === "medium"
                                ? "bg-warning/20 text-navy"
                                : "bg-pitch/15 text-pitch-strong"
                          )}
                        >
                          {rotLabel(row.rotationFlag)}
                        </span>
                      ) : null}
                      {row.gameweekId ? (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-muted-foreground">
                          {format(copy.gwOption, { gw: row.gameweekId })}
                        </span>
                      ) : null}
                    </div>
                    {row.doctorNote ? (
                      <p className="mt-0.5 text-micro text-muted-foreground">
                        {row.doctorNote}
                      </p>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDelete(row.playerId)}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-danger/25 bg-danger/5 px-2.5 py-1 text-micro font-extrabold text-danger hover:bg-danger/15 disabled:opacity-50"
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    <span>{copy.deleteCta}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
