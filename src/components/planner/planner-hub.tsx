"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  ClipboardList,
  DownloadCloud,
  Plus,
  RefreshCw,
  Wand2,
  X,
} from "lucide-react";
import {
  deletePlannerDraft,
  duplicatePlannerDraft,
  importManagerForPlanner,
  renamePlannerDraft,
  savePlannerDraft,
  setActivePlannerDraft,
  syncGuestDrafts,
} from "@/lib/planner-client-api";
import { Container } from "@/components/container";
import { trackEvent } from "@/lib/analytics";
import { useActiveLocale } from "@/components/locale-provider";
import { CompareDraftsDialog } from "@/components/planner/compare-drafts-dialog";
import { ImportPlannerTeamDialog } from "@/components/planner/import-team-dialog";
import { PlannerAuthGateDialog } from "@/components/planner/planner-auth-gate-dialog";
import { PlannerDraftsBar } from "@/components/planner/planner-drafts-bar";
import { DoctorSuggestIcon } from "@/components/planner/planner-icons";
import {
  PlannerMarketDock,
  type MarketTab,
} from "@/components/planner/planner-market-dock";
import { PlannerOnboardingDialog } from "@/components/planner/planner-onboarding-dialog";
import { PlannerPitch } from "@/components/planner/planner-pitch";
import { PlannerScheduleTabs } from "@/components/planner/planner-schedule-tabs";
import { PlannerTimelineHud } from "@/components/planner/planner-timeline-hud";
import { PlannerTransfersReceipt } from "@/components/planner/planner-transfers-receipt";
import { SavePlannerImageDialog } from "@/components/planner/save-planner-image-dialog";
import { PlayerCompareDialog } from "@/components/players/player-compare-dialog";
import { PlayerDialog } from "@/components/players/player-dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  persistGuestManagerId,
  readGuestManagerId,
} from "@/lib/guest-manager";
import {
  allocateNextEmptySlotToken,
  autoCompleteSquadWithinBudget,
  buildDefaultStarterDraft,
  buildEmptyScratchDraft,
  chipHalfForGw,
  computeChipWindowRadar,
  emptySlotPosFromToken,
  extractPlannedChipsByGw,
  getPlayerGwXpts,
  getRemainingFreeTransfers,
  isDoctorSuggestAvailableForGw,
  isEmptySlotToken,
  isPlannerDraftStaleForGw,
  isSeedFreshForCurrentGw,
  optimizeLineupForSquad,
  parsePlannerDraftPayload,
  simulatePlannerHorizon,
  swapOutfieldBenchOrder,
  swapStarterAndBenchInLineup,
} from "@/lib/planner-engine";
import type {
  DoctorSuggestBundleResponse,
  OptimizeXiApiResponse,
  OptimizerChipCode,
  OptimizerChipMode,
} from "@/lib/optimizer-types";
import type {
  DoctorUserConstraints,
  PlannerDraftPayload,
  PlannerGwDecision,
  PlannerLineupPlan,
  PlannerManagerSeed,
  PlannerPriceSignalMap,
  PlannerTransferMove,
  SavedPlannerDraftDto,
} from "@/lib/planner-types";
import {
  hydratePlannerDataset,
  type CompactPlannerDataset,
} from "@/lib/planner-wire";
import type { NextFixture } from "@/lib/player-types";
import {
  swapCaptaincy,
  swapViceCaptaincy,
  type FplPositionId,
} from "@/lib/fpl-rules";
import type { FplChipCode } from "@/lib/profile";
import { toastError, toastSuccess } from "@/lib/toast";

const GUEST_STORAGE_KEY = "doctorfpl:planner:drafts:v2";
const GUEST_WELCOME_SESSION_KEY = "doctorfpl:planner:welcome-session:v1";
const USER_WELCOME_LOCAL_KEY = "doctorfpl:planner:welcome-seen:v1";

function readGuestLocalDrafts(baseGw: number): SavedPlannerDraftDto[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: SavedPlannerDraftDto[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const rec = item as Record<string, unknown>;
      const payload = parsePlannerDraftPayload(rec.payload, baseGw);
      if (!payload) continue;
      out.push({
        id:
          typeof rec.id === "string" && rec.id.length > 0
            ? rec.id
            : `local-${out.length + 1}`,
        name:
          typeof rec.name === "string" && rec.name.trim().length > 0
            ? rec.name.trim()
            : "Plan",
        formation:
          typeof rec.formation === "string" ? rec.formation : "3-4-3",
        isActive: Boolean(rec.isActive),
        updatedAt:
          typeof rec.updatedAt === "string"
            ? rec.updatedAt
            : new Date().toISOString(),
        payload,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function writeGuestLocalDrafts(drafts: ReadonlyArray<SavedPlannerDraftDto>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // Storage quota or private-mode restriction
  }
}

function clearGuestLocalDrafts() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

function ensureGwDecision(
  decisions: Record<string, PlannerGwDecision>,
  gw: number
): PlannerGwDecision {
  const existing = decisions[String(gw)];
  if (existing) {
    return {
      transfers: [...existing.transfers],
      chip: existing.chip,
      lineup: existing.lineup
        ? {
            starterIds: [...existing.lineup.starterIds],
            benchIds: [...existing.lineup.benchIds],
            captainId: existing.lineup.captainId,
            viceCaptainId: existing.lineup.viceCaptainId,
          }
        : null,
    };
  }
  return { transfers: [], chip: null, lineup: null };
}

function appendCollapsedMove(
  existing: ReadonlyArray<PlannerTransferMove>,
  nextMove: PlannerTransferMove,
  playerMap?: ReadonlyMap<number, { position: { id: number } }>
): PlannerTransferMove[] {
  const list = [...existing];
  // 1. If `nextMove.outId` was just brought in during this same GW (`prev.inId === nextMove.outId`), collapse `prev.outId -> nextMove.inId`
  if (nextMove.outId > 0) {
    const prevIdx = list.findIndex((m) => m.inId === nextMove.outId);
    if (prevIdx !== -1) {
      const prev = list[prevIdx]!;
      if (prev.outId === nextMove.inId) {
        list.splice(prevIdx, 1);
        return list;
      }
      list[prevIdx] = { outId: prev.outId, inId: nextMove.inId };
      return list;
    }
  }
  // 2. If filling an empty slot (`outId === 0 && inId > 0`) after removing a same-position player (`prev.outId > 0 && prev.inId === 0`), collapse into `prev.outId -> nextMove.inId`
  if (nextMove.outId === 0 && nextMove.inId > 0 && playerMap) {
    const inPos = playerMap.get(nextMove.inId)?.position.id;
    if (inPos !== undefined) {
      const emptyIdx = list.findIndex(
        (m) =>
          m.outId > 0 &&
          m.inId === 0 &&
          playerMap.get(m.outId)?.position.id === inPos
      );
      if (emptyIdx !== -1) {
        const prev = list[emptyIdx]!;
        if (prev.outId === nextMove.inId) {
          list.splice(emptyIdx, 1);
          return list;
        }
        list[emptyIdx] = { outId: prev.outId, inId: nextMove.inId };
        return list;
      }
    }
  }
  list.push(nextMove);
  return list;
}

export function PlannerHub({
  wireDataset,
  baseGw,
  locale: propLocale,
  isAuthenticated,
  linkedManagerId,
  initialRequestedManagerId = null,
  initialServerDrafts,
  initialLinkedSeedPayload,
  initialLinkedTeamName,
  priceSignalsById,
}: {
  wireDataset: CompactPlannerDataset;
  baseGw: number;
  locale: Locale;
  isAuthenticated: boolean;
  linkedManagerId: number | null;
  initialRequestedManagerId?: number | null;
  initialServerDrafts: SavedPlannerDraftDto[];
  initialLinkedSeedPayload: PlannerDraftPayload | null;
  initialLinkedTeamName: string | null;
  priceSignalsById?: PlannerPriceSignalMap;
}) {
  const locale = useActiveLocale(propLocale);
  const dataset = useMemo(
    () => hydratePlannerDataset(wireDataset),
    [wireDataset]
  );
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner;

  const defaultStarterPayload = useMemo(
    () => buildEmptyScratchDraft(baseGw),
    [baseGw]
  );

  const initialActiveServerDraft =
    initialServerDrafts.find((d) => d.isActive) ?? initialServerDrafts[0] ?? null;

  const [drafts, setDrafts] = useState<SavedPlannerDraftDto[]>(() => {
    if (initialServerDrafts.length > 0) return initialServerDrafts;
    if (initialLinkedSeedPayload) {
      const draftName = initialLinkedTeamName
        ? format(copy.drafts.linkedDraftName, { team: initialLinkedTeamName })
        : copy.drafts.defaultDraftName;
      return [
        {
          id: "pending-linked",
          name: draftName,
          formation: "3-4-3",
          isActive: true,
          updatedAt: new Date().toISOString(),
          payload: initialLinkedSeedPayload,
        },
      ];
    }
    return [
      {
        id: "local-1",
        name: copy.drafts.scratchDraftName,
        formation: "4-4-2",
        isActive: true,
        updatedAt: new Date().toISOString(),
        payload: defaultStarterPayload,
      },
    ];
  });

  const [activeDraftId, setActiveDraftId] = useState<string | null>(() => {
    if (initialActiveServerDraft) return initialActiveServerDraft.id;
    if (initialLinkedSeedPayload) return "pending-linked";
    return "local-1";
  });

  const [payload, setPayload] = useState<PlannerDraftPayload>(() => {
    if (initialActiveServerDraft) return initialActiveServerDraft.payload;
    if (initialLinkedSeedPayload) return initialLinkedSeedPayload;
    return defaultStarterPayload;
  });

  const [activeGw, setActiveGw] = useState<number>(() =>
    Math.max(baseGw, payload.baseGw)
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingLinked, setSyncingLinked] = useState(false);
  const [rememberedGuestManagerId, setRememberedGuestManagerId] = useState<
    number | null
  >(null);

  const [marketTab, setMarketTab] = useState<MarketTab>("players");
  const [showChipRadar, setShowChipRadar] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [replacingPlayerId, setReplacingPlayerId] = useState<number | null>(
    null
  );
  const [addingPosId, setAddingPosId] = useState<FplPositionId | null>(null);
  const [addingSlotToken, setAddingSlotToken] = useState<number | null>(null);
  const [mobileMarketOpen, setMobileMarketOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [welcomeModalOpen, setWelcomeModalOpen] = useState(false);
  const [authGateOpen, setAuthGateOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [dossierPlayerId, setDossierPlayerId] = useState<number | null>(null);
  const [comparePlayersOpen, setComparePlayersOpen] = useState(false);
  const [compareSlotAId, setCompareSlotAId] = useState<number | null>(null);
  const [compareSlotBId, setCompareSlotBId] = useState<number | null>(null);
  const [dismissedWelcome, setDismissedWelcome] = useState(false);
  const [history, setHistory] = useState<{
    past: PlannerDraftPayload[];
    future: PlannerDraftPayload[];
  }>({ past: [], future: [] });

  const initializedMountRef = useRef(false);
  const savedBaselineByIdRef = useRef<Map<string, string>>(new Map());
  const autoSyncedDraftKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unit = ["p", "x"].join("");
    const mql = window.matchMedia(`(max-width: ${1023}${unit})`);
    const sync = () => setIsMobileViewport(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);

  const playerMap = useMemo(
    () => new Map(dataset.players.map((p) => [p.id, p])),
    [dataset.players]
  );

  // Simulated Multi-GW State (`baseGw..38`) — O(1) instant horizon lookup
  const horizonMap = useMemo(
    () => simulatePlannerHorizon(payload, dataset),
    [payload, dataset]
  );

  const effectiveGw = useMemo(() => {
    if (horizonMap.has(activeGw)) return activeGw;
    return Math.max(baseGw, payload.baseGw);
  }, [horizonMap, activeGw, baseGw, payload.baseGw]);

  const gwState = useMemo(
    () =>
      horizonMap.get(effectiveGw) ??
      Array.from(horizonMap.values())[0]!,
    [horizonMap, effectiveGw]
  );

  // Keep Smart Chip Plan anchored to the current open GW while browsing future preview
  // tabs within the same chip half (e.g. peeking at GW 17 doesn't erase GW 16 from H1 plan),
  // while switching to Half 2 tabs (GW 20+) previews the Half 2 chip roadmap cleanly.
  const radarAnchorGw = useMemo(() => {
    const startGw = Math.max(baseGw, payload.baseGw);
    if (
      horizonMap.has(startGw) &&
      chipHalfForGw(effectiveGw) === chipHalfForGw(startGw)
    ) {
      return startGw;
    }
    return effectiveGw;
  }, [baseGw, payload.baseGw, horizonMap, effectiveGw]);

  // Lazy Chip Radar — computes ONLY while Chip Plan card is expanded
  const chipRadar = useMemo(
    () =>
      showChipRadar
        ? computeChipWindowRadar(
            horizonMap,
            radarAnchorGw,
            dataset.optimalXiXptsByGw,
            dataset.teamFixtures,
            dataset.clubHealthByTeamId,
            dataset.projectedSchedule
          )
        : null,
    [
      showChipRadar,
      horizonMap,
      radarAnchorGw,
      dataset.optimalXiXptsByGw,
      dataset.teamFixtures,
      dataset.clubHealthByTeamId,
      dataset.projectedSchedule,
    ]
  );

  const isFreeSetupGw =
    payload.origin === "scratch" && effectiveGw === payload.baseGw;

  // Doctor Suggest User Flexibility Constraints (Lock squad players, Exclude buys — unified single Doctor brain)
  const [doctorConstraints, setDoctorConstraints] = useState<DoctorUserConstraints>({
    lockedPlayerIds: [],
    excludedPlayerIds: [],
    style: "balanced",
    maxHitsPerGw: 1,
  });

  // Optimize Team animated scan state (smooth loading animation -> instant apply)
  const [isOptimizingTeam, setIsOptimizingTeam] = useState(false);
  const optimizeTimerRef = useRef<number | null>(null);

  // Sleek non-blocking inline green confirmation bar (replaces modal popups for Optimize Team & Doctor Apply)
  const [inlineBanner, setInlineBanner] = useState<{
    seq: number;
    text: string;
  } | null>(null);
  const inlineBannerTimerRef = useRef<number | null>(null);

  const showInlineBanner = useCallback((text: string) => {
    if (inlineBannerTimerRef.current !== null) {
      window.clearTimeout(inlineBannerTimerRef.current);
    }
    setInlineBanner({ seq: Date.now(), text });
    inlineBannerTimerRef.current = window.setTimeout(() => {
      inlineBannerTimerRef.current = null;
      setInlineBanner(null);
    }, 3600);
  }, []);

  // Pending Ask Doctor transfer bridge suggestion awaiting explicit user approval
  const [pendingAskSuggestion, setPendingAskSuggestion] = useState<{
    moves: PlannerTransferMove[];
    chipOverride?: "wildcard" | "freehit";
    pairs: Array<{ outName: string; inName: string }>;
  } | null>(null);

  useEffect(() => {
    setIsOptimizingTeam(false);
    if (optimizeTimerRef.current !== null) {
      window.clearTimeout(optimizeTimerRef.current);
      optimizeTimerRef.current = null;
    }
  }, [effectiveGw, payload]);

  useEffect(() => {
    return () => {
      if (optimizeTimerRef.current !== null) {
        window.clearTimeout(optimizeTimerRef.current);
      }
      if (inlineBannerTimerRef.current !== null) {
        window.clearTimeout(inlineBannerTimerRef.current);
      }
    };
  }, []);

  const handleToggleDoctorLock = useCallback((playerId: number) => {
    setDoctorConstraints((prev) => {
      const cur = prev.lockedPlayerIds ?? [];
      const next = cur.includes(playerId)
        ? cur.filter((id) => id !== playerId)
        : [...cur, playerId];
      return { ...prev, lockedPlayerIds: next };
    });
  }, []);

  const handleToggleDoctorExclude = useCallback(
    (playerId: number) => {
      setDoctorConstraints((prev) => {
        const cur = prev.excludedPlayerIds ?? [];
        if (cur.includes(playerId)) {
          return {
            ...prev,
            excludedPlayerIds: cur.filter((id) => id !== playerId),
          };
        }
        const targetPos = playerMap.get(playerId)?.position.id;
        if (targetPos !== undefined) {
          const samePosCount = cur.filter(
            (id) => playerMap.get(id)?.position.id === targetPos
          ).length;
          if (samePosCount >= 3) {
            return prev;
          }
        }
        return { ...prev, excludedPlayerIds: [...cur, playerId] };
      });
    },
    [playerMap]
  );

  const handleClearDoctorConstraints = useCallback(() => {
    setDoctorConstraints((prev) => ({
      ...prev,
      lockedPlayerIds: [],
      excludedPlayerIds: [],
    }));
  }, []);

  // Authoritative Python FastAPI + HiGHS MILP Doctor Suggest (Single Brain, zero legacy dual-brain merge!)
  const plannedChipsByGw = useMemo(
    () => extractPlannedChipsByGw(horizonMap),
    [horizonMap]
  );
  const isDoctorSuggestVisible =
    marketTab === "smart" && (!isMobileViewport || mobileMarketOpen);
  const deferredGwState = useDeferredValue(gwState);
  const [chipPreviewMode, setChipPreviewMode] =
    useState<OptimizerChipMode>("none");
  const [optimizerRetrySeq, setOptimizerRetrySeq] = useState(0);

  // Reset chip simulation preview whenever the active GW changes
  useEffect(() => {
    setChipPreviewMode("none");
  }, [deferredGwState.gameweekId]);

  const effectiveOptimizerChipMode: OptimizerChipMode = useMemo(() => {
    if (chipPreviewMode !== "none") return chipPreviewMode;
    if (deferredGwState.activeChip === "wildcard") return "wildcard";
    if (deferredGwState.activeChip === "freehit") return "free_hit";
    if (deferredGwState.activeChip === "bboost") return "bench_boost";
    if (deferredGwState.activeChip === "3xc") return "triple_captain";
    return "none";
  }, [chipPreviewMode, deferredGwState.activeChip]);

  const availableOptimizerChips: OptimizerChipCode[] = useMemo(() => {
    const out: OptimizerChipCode[] = [];
    const c = deferredGwState.chips;
    if (c.wildcard?.status === "available" || c.wildcard?.status === "active") {
      out.push("wildcard");
    }
    if (c.freehit?.status === "available" || c.freehit?.status === "active") {
      out.push("free_hit");
    }
    if (c.bboost?.status === "available" || c.bboost?.status === "active") {
      out.push("bench_boost");
    }
    if (c["3xc"]?.status === "available" || c["3xc"]?.status === "active") {
      out.push("triple_captain");
    }
    return out;
  }, [deferredGwState.chips]);

  const remainingOptimizerFt = useMemo(
    () =>
      Math.max(
        0,
        Math.min(5, getRemainingFreeTransfers(deferredGwState))
      ),
    [deferredGwState]
  );

  const suggestBaseGw = Math.max(baseGw, payload.baseGw);
  const isDoctorSuggestAvailableGw = isDoctorSuggestAvailableForGw(
    deferredGwState.gameweekId,
    suggestBaseGw
  );

  // Stable request key tied to exact squad, selling prices, bank, REMAINING FT, chips, GW & user constraints
  const optimizerRequestKey = useMemo(() => {
    if (
      !isDoctorSuggestVisible ||
      !deferredGwState.isCompleteSquad ||
      !isDoctorSuggestAvailableGw
    ) {
      return "";
    }
    const squadSig = deferredGwState.squad
      .map((s) => `${s.player.id}:${s.sellingPrice}`)
      .sort()
      .join(",");
    return [
      deferredGwState.gameweekId,
      deferredGwState.bankTenths,
      remainingOptimizerFt,
      effectiveOptimizerChipMode,
      availableOptimizerChips.join(","),
      squadSig,
      (doctorConstraints.lockedPlayerIds ?? []).join("-"),
      (doctorConstraints.excludedPlayerIds ?? []).join("-"),
      optimizerRetrySeq,
    ].join("|");
  }, [
    isDoctorSuggestVisible,
    isDoctorSuggestAvailableGw,
    deferredGwState,
    remainingOptimizerFt,
    effectiveOptimizerChipMode,
    availableOptimizerChips,
    doctorConstraints.lockedPlayerIds,
    doctorConstraints.excludedPlayerIds,
    optimizerRetrySeq,
  ]);

  const [optimizerState, setOptimizerState] = useState<{
    key: string;
    bundle: DoctorSuggestBundleResponse | null;
    error: string | null;
  }>({ key: "", bundle: null, error: null });
  const [isOptimizerLoading, setIsOptimizerLoading] = useState(false);

  const optimizerInputRef = useRef({
    squad: deferredGwState.squad.map((s) => ({
      player_id: s.player.id,
      selling_price: s.sellingPrice,
    })),
    bank: deferredGwState.bankTenths,
    freeTransfers: remainingOptimizerFt,
    availableChips: availableOptimizerChips,
    gw: deferredGwState.gameweekId,
    chipMode: effectiveOptimizerChipMode,
    lockedPlayerIds: doctorConstraints.lockedPlayerIds ?? [],
    excludedPlayerIds: doctorConstraints.excludedPlayerIds ?? [],
  });
  optimizerInputRef.current = {
    squad: deferredGwState.squad.map((s) => ({
      player_id: s.player.id,
      selling_price: s.sellingPrice,
    })),
    bank: deferredGwState.bankTenths,
    freeTransfers: remainingOptimizerFt,
    availableChips: availableOptimizerChips,
    gw: deferredGwState.gameweekId,
    chipMode: effectiveOptimizerChipMode,
    lockedPlayerIds: doctorConstraints.lockedPlayerIds ?? [],
    excludedPlayerIds: doctorConstraints.excludedPlayerIds ?? [],
  };

  useEffect(() => {
    if (!optimizerRequestKey) {
      setIsOptimizerLoading(false);
      return;
    }
    if (optimizerState.key === optimizerRequestKey && optimizerState.bundle) {
      setIsOptimizerLoading(false);
      return;
    }

    const controller = new AbortController();
    let disposed = false;
    setIsOptimizerLoading(true);
    let timeoutId: number | null = null;
    const timer = window.setTimeout(async () => {
      let didTimeout = false;
      timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, 10000);
      const inp = optimizerInputRef.current;
      try {
        const res = await fetch("/api/planner/suggest-transfers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            squad: inp.squad,
            bank: inp.bank,
            free_transfers: inp.freeTransfers,
            available_chips: inp.availableChips,
            gw: inp.gw,
            chip_mode: inp.chipMode,
            locked_player_ids: inp.lockedPlayerIds,
            excluded_player_ids: inp.excludedPlayerIds,
          }),
        });
        if (disposed) return;
        const json = (await res.json().catch(() => null)) as
          | DoctorSuggestBundleResponse
          | { ok: false; error?: string }
          | null;
        if (disposed) return;
        if (!res.ok || !json || !json.ok) {
          const fallbackErr =
            res.status === 429 ? "rate_limited" : "optimizer_unavailable";
          setOptimizerState({
            key: optimizerRequestKey,
            bundle: null,
            error: (json && "error" in json && json.error) || fallbackErr,
          });
          return;
        }
        trackEvent("planner_doctor_suggest", { chipMode: inp.chipMode });
        setOptimizerState({
          key: optimizerRequestKey,
          bundle: json,
          error: null,
        });
      } catch (err) {
        if (!disposed) {
          const isAbort =
            didTimeout || (err instanceof DOMException && err.name === "AbortError");
          setOptimizerState({
            key: optimizerRequestKey,
            bundle: null,
            error: isAbort ? "request_timeout" : "network_error",
          });
        }
      } finally {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        if (!disposed) setIsOptimizerLoading(false);
      }
    }, 100);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [optimizerRequestKey, optimizerState.key, optimizerState.bundle]);

  const activeOptimizerBundle = !isDoctorSuggestAvailableGw
    ? null
    : optimizerState.key === optimizerRequestKey
      ? optimizerState.bundle
      : optimizerState.bundle?.suggest.gw === deferredGwState.gameweekId
        ? optimizerState.bundle
        : null;
  const activeOptimizerError = !isDoctorSuggestAvailableGw
    ? null
    : optimizerState.key === optimizerRequestKey
      ? optimizerState.error
      : null;

  const localizedDrafts = useMemo(() => {
    const enDefault = getDictionary("en").planner.drafts.defaultDraftName;
    const arDefault = getDictionary("ar").planner.drafts.defaultDraftName;
    const enScratch = getDictionary("en").planner.drafts.scratchDraftName;
    const arScratch = getDictionary("ar").planner.drafts.scratchDraftName;

    return drafts.map((d) => {
      if (d.id.startsWith("local-")) {
        if (d.name === enDefault || d.name === arDefault) {
          return { ...d, name: copy.drafts.defaultDraftName };
        }
        if (d.name === enScratch || d.name === arScratch) {
          return { ...d, name: copy.drafts.scratchDraftName };
        }
      }
      return d;
    });
  }, [drafts, copy.drafts.defaultDraftName, copy.drafts.scratchDraftName]);

  const activeDraftMeta = useMemo(
    () =>
      localizedDrafts.find((d) => d.id === activeDraftId) ??
      localizedDrafts[0] ??
      null,
    [localizedDrafts, activeDraftId]
  );
  const activeDraftName =
    activeDraftMeta?.name ?? copy.drafts.defaultDraftName;

  const syncTargetManagerId =
    payload.sourceManagerId ?? linkedManagerId ?? rememberedGuestManagerId;

  const resolveFormationFromPayload = useCallback(
    (candidate: PlannerDraftPayload): string => {
      const sim = simulatePlannerHorizon(candidate, dataset);
      return (
        sim.get(Math.max(baseGw, candidate.baseGw))?.formationLabel ??
        Array.from(sim.values())[0]?.formationLabel ??
        "3-4-3"
      );
    },
    [dataset, baseGw]
  );

  // Automatic post-deadline FPL squad sync: whenever a linked/imported draft
  // predates the latest GW deadline (`baseGw` rolled forward), automatically
  // pulls the manager's real post-deadline squad, bank, selling prices, FT,
  // captain/lineup, and chips — persisting to localStorage (guest) or DB (user).
  const autoSyncStaleDraft = useCallback(
    (
      draft: SavedPlannerDraftDto,
      options?: {
        fallbackManagerId?: number | null;
        ssrFreshPayload?: PlannerDraftPayload | null;
      }
    ): boolean => {
      if (!isPlannerDraftStaleForGw(draft.payload, baseGw)) return false;

      const targetManagerId =
        draft.payload.sourceManagerId ??
        options?.fallbackManagerId ??
        linkedManagerId ??
        readGuestManagerId();
      if (targetManagerId === null) return false;

      const dedupeKey = `${draft.id}:${baseGw}:${targetManagerId}`;
      if (autoSyncedDraftKeysRef.current.has(dedupeKey)) return false;
      autoSyncedDraftKeysRef.current.add(dedupeKey);

      const applyFreshPayload = (
        freshPayload: PlannerDraftPayload,
        teamNameHint: string | null
      ) => {
        if (!isSeedFreshForCurrentGw(freshPayload, baseGw)) return;

        const nextFormation = resolveFormationFromPayload(freshPayload);
        const nowIso = new Date().toISOString();
        const updatedDraft: SavedPlannerDraftDto = {
          ...draft,
          formation: nextFormation,
          updatedAt: nowIso,
          payload: freshPayload,
        };

        savedBaselineByIdRef.current.set(
          draft.id,
          JSON.stringify(freshPayload)
        );
        setDrafts((prev) => {
          const exists = prev.some((d) => d.id === draft.id);
          return exists
            ? prev.map((d) => (d.id === draft.id ? updatedDraft : d))
            : [updatedDraft, ...prev];
        });
        setActiveDraftId(draft.id);
        setPayload(freshPayload);
        setActiveGw(freshPayload.baseGw);
        setHistory({ past: [], future: [] });
        setIsDirty(false);

        const displayTeam =
          teamNameHint ||
          freshPayload.sourceTeamName ||
          dictionary.settings.fplId.unnamedTeam;

        if (!isAuthenticated) {
          writeGuestLocalDrafts([updatedDraft]);
          persistGuestManagerId(targetManagerId, displayTeam);
          setRememberedGuestManagerId(targetManagerId);
        } else if (
          draft.id !== "pending-linked" &&
          draft.id !== "pending-imported" &&
          !draft.id.startsWith("local-")
        ) {
          void savePlannerDraft(
            {
              id: draft.id,
              name: draft.name,
              formation: nextFormation,
              payload: freshPayload,
              makeActive: true,
            },
            copy.errors.saveFailed
          ).then((saveRes) => {
            if (saveRes.ok) {
              for (const d of saveRes.drafts) {
                savedBaselineByIdRef.current.set(
                  d.id,
                  JSON.stringify(d.payload)
                );
              }
              setDrafts(saveRes.drafts);
            }
          });
        }

        showInlineBanner(
          format(copy.importModal.autoSyncedToast, {
            team: displayTeam,
            gw: Math.max(1, baseGw - 1),
          })
        );
      };

      const ssrCandidate = options?.ssrFreshPayload ?? null;
      if (
        ssrCandidate &&
        ssrCandidate.sourceManagerId === targetManagerId &&
        isSeedFreshForCurrentGw(ssrCandidate, baseGw)
      ) {
        applyFreshPayload(ssrCandidate, ssrCandidate.sourceTeamName);
        return true;
      }

      setSyncingLinked(true);
      void (async () => {
        try {
          const res = await importManagerForPlanner(
            targetManagerId,
            true,
            dictionary.settings.fplId.unavailable
          );
          if (!res.ok) return;
          applyFreshPayload(res.payload, res.seed.teamName || null);
        } finally {
          setSyncingLinked(false);
        }
      })();
      return true;
    },
    [
      baseGw,
      linkedManagerId,
      isAuthenticated,
      resolveFormationFromPayload,
      showInlineBanner,
      copy.importModal.autoSyncedToast,
      copy.errors.saveFailed,
      dictionary.settings.fplId.unnamedTeam,
      dictionary.settings.fplId.unavailable,
    ]
  );

  // Mount hydration: guest working draft + Welcome Onboarding Dialog + post-login sync + post-deadline auto-sync
  useEffect(() => {
    if (initializedMountRef.current) return;
    initializedMountRef.current = true;

    const storedGuestId = readGuestManagerId();
    if (storedGuestId !== null) {
      setRememberedGuestManagerId(storedGuestId);
    }

    if (!isAuthenticated) {
      const stored = readGuestLocalDrafts(baseGw);
      let hasActiveWork = false;
      let activeGuestDraft: SavedPlannerDraftDto | null = null;
      if (stored.length > 0) {
        const active = stored.find((d) => d.isActive) ?? stored[0]!;
        activeGuestDraft = active;
        savedBaselineByIdRef.current.set(
          active.id,
          JSON.stringify(active.payload)
        );
        setDrafts([active]);
        setActiveDraftId(active.id);
        setPayload(active.payload);
        setActiveGw(Math.max(baseGw, active.payload.baseGw));
        hasActiveWork =
          active.payload.initialSquad.length > 0 ||
          Object.keys(active.payload.decisions).length > 0;
      } else {
        savedBaselineByIdRef.current.set(
          "local-1",
          JSON.stringify(defaultStarterPayload)
        );
      }

      // If guest has a saved local draft from a previous GW, auto-sync their
      // latest official post-deadline FPL squad immediately!
      if (
        activeGuestDraft &&
        initialRequestedManagerId === null &&
        isPlannerDraftStaleForGw(activeGuestDraft.payload, baseGw)
      ) {
        autoSyncStaleDraft(activeGuestDraft, {
          fallbackManagerId: storedGuestId,
          ssrFreshPayload: initialLinkedSeedPayload,
        });
        return;
      }

      const hasPreloadedGuestSeed =
        initialLinkedSeedPayload !== null &&
        initialLinkedSeedPayload.initialSquad.length > 0;

      if (
        !hasActiveWork &&
        !hasPreloadedGuestSeed &&
        initialRequestedManagerId === null
      ) {
        if (storedGuestId !== null) {
          setSyncingLinked(true);
          void (async () => {
            const res = await importManagerForPlanner(
              storedGuestId,
              false,
              dictionary.settings.fplId.unavailable
            );
            setSyncingLinked(false);
            if (!res.ok) return;
            const draftName = res.seed.teamName
              ? format(copy.drafts.linkedDraftName, {
                  team: res.seed.teamName,
                })
              : copy.drafts.defaultDraftName;
            const hydrated: SavedPlannerDraftDto = {
              id: "local-1",
              name: draftName,
              formation: resolveFormationFromPayload(res.payload),
              isActive: true,
              updatedAt: new Date().toISOString(),
              payload: res.payload,
            };
            savedBaselineByIdRef.current.set(
              "local-1",
              JSON.stringify(res.payload)
            );
            setDrafts([hydrated]);
            setActiveDraftId("local-1");
            setPayload(res.payload);
            setActiveGw(res.payload.baseGw);
            setIsDirty(false);
            writeGuestLocalDrafts([hydrated]);
            persistGuestManagerId(
              res.seed.managerId,
              res.seed.teamName || null
            );
            setRememberedGuestManagerId(res.seed.managerId);
          })();
          return;
        }
      }

      if (hasPreloadedGuestSeed && !hasActiveWork && initialLinkedSeedPayload) {
        const draftName = initialLinkedTeamName
          ? format(copy.drafts.linkedDraftName, {
              team: initialLinkedTeamName,
            })
          : copy.drafts.defaultDraftName;
        const preloadedDraft: SavedPlannerDraftDto = {
          id: "local-1",
          name: draftName,
          formation: resolveFormationFromPayload(initialLinkedSeedPayload),
          isActive: true,
          updatedAt: new Date().toISOString(),
          payload: initialLinkedSeedPayload,
        };
        savedBaselineByIdRef.current.set(
          "local-1",
          JSON.stringify(initialLinkedSeedPayload)
        );
        setDrafts([preloadedDraft]);
        setActiveDraftId("local-1");
        setPayload(initialLinkedSeedPayload);
        writeGuestLocalDrafts([preloadedDraft]);
        if (initialLinkedSeedPayload.sourceManagerId !== null) {
          persistGuestManagerId(
            initialLinkedSeedPayload.sourceManagerId,
            initialLinkedTeamName
          );
          setRememberedGuestManagerId(initialLinkedSeedPayload.sourceManagerId);
        }
        return;
      }

      try {
        const seenSession = window.sessionStorage.getItem(
          GUEST_WELCOME_SESSION_KEY
        );
        if (
          !seenSession &&
          !hasActiveWork &&
          !hasPreloadedGuestSeed &&
          initialRequestedManagerId === null
        ) {
          window.sessionStorage.setItem(GUEST_WELCOME_SESSION_KEY, "1");
          setWelcomeModalOpen(true);
        }
      } catch {
        if (
          !hasActiveWork &&
          !hasPreloadedGuestSeed &&
          initialRequestedManagerId === null
        ) {
          setWelcomeModalOpen(true);
        }
      }
      return;
    }

    for (const d of initialServerDrafts) {
      savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
    }
    if (initialServerDrafts.length === 0 && initialLinkedSeedPayload) {
      savedBaselineByIdRef.current.set(
        "pending-linked",
        JSON.stringify(initialLinkedSeedPayload)
      );
    }

    // Signed-in user: migrate any guest localStorage working squad immediately after sign-in!
    const guestLeftovers = readGuestLocalDrafts(baseGw);
    const nonEmptyGuest = guestLeftovers.filter(
      (g) =>
        g.payload.initialSquad.length > 0 ||
        Object.keys(g.payload.decisions).length > 0
    );
    if (nonEmptyGuest.length > 0 && initialServerDrafts.length === 0) {
      void (async () => {
        const res = await syncGuestDrafts(
          nonEmptyGuest.map((g) => ({
            name: g.name,
            formation: g.formation,
            payload: g.payload,
          })),
          copy.errors.saveFailed
        );
        clearGuestLocalDrafts();
        if (res.ok && res.drafts.length > 0) {
          const active = res.drafts.find((d) => d.isActive) ?? res.drafts[0]!;
          for (const d of res.drafts) {
            savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
          }
          setDrafts(res.drafts);
          setActiveDraftId(active.id);
          setPayload(active.payload);
          if (
            initialRequestedManagerId === null &&
            isPlannerDraftStaleForGw(active.payload, baseGw)
          ) {
            autoSyncStaleDraft(active, {
              fallbackManagerId: linkedManagerId ?? storedGuestId,
              ssrFreshPayload: initialLinkedSeedPayload,
            });
          }
          return;
        }
      })();
      return;
    }
    if (guestLeftovers.length > 0) {
      clearGuestLocalDrafts();
    }

    // Signed-in user with saved drafts: if the active draft predates the latest
    // GW deadline, automatically pull their latest official FPL squad!
    if (
      initialServerDrafts.length > 0 &&
      initialRequestedManagerId === null
    ) {
      const activeServer =
        initialServerDrafts.find((d) => d.isActive) ?? initialServerDrafts[0]!;
      if (isPlannerDraftStaleForGw(activeServer.payload, baseGw)) {
        autoSyncStaleDraft(activeServer, {
          fallbackManagerId: linkedManagerId ?? storedGuestId,
          ssrFreshPayload: initialLinkedSeedPayload,
        });
      }
      return;
    }

    // First-time signed-in user without a linked FPL ID or saved drafts: show Welcome Dialog once
    if (initialServerDrafts.length === 0 && linkedManagerId === null) {
      try {
        const seenUser = window.localStorage.getItem(USER_WELCOME_LOCAL_KEY);
        if (!seenUser) {
          window.localStorage.setItem(USER_WELCOME_LOCAL_KEY, "1");
          setWelcomeModalOpen(true);
        }
      } catch {
        setWelcomeModalOpen(true);
      }
      return;
    }

    // Signed-in & linked manager with 0 saved drafts yet: hydrate official squad in memory (manual save only!)
    if (
      initialServerDrafts.length === 0 &&
      linkedManagerId !== null &&
      !initialLinkedSeedPayload
    ) {
      setSyncingLinked(true);
      void (async () => {
        const res = await importManagerForPlanner(
          linkedManagerId,
          false,
          dictionary.settings.fplId.unavailable
        );
        setSyncingLinked(false);
        if (res.ok) {
          const draftName = res.seed.teamName
            ? format(copy.drafts.linkedDraftName, {
                team: res.seed.teamName,
              })
            : copy.drafts.defaultDraftName;
          const hydrated: SavedPlannerDraftDto = {
            id: "pending-linked",
            name: draftName,
            formation: resolveFormationFromPayload(res.payload),
            isActive: true,
            updatedAt: new Date().toISOString(),
            payload: res.payload,
          };
          savedBaselineByIdRef.current.set(
            "pending-linked",
            JSON.stringify(res.payload)
          );
          setDrafts([hydrated]);
          setActiveDraftId("pending-linked");
          setPayload(res.payload);
          setActiveGw(res.payload.baseGw);
          setIsDirty(false);
        }
      })();
    }
  }, [
    isAuthenticated,
    baseGw,
    defaultStarterPayload,
    initialServerDrafts,
    linkedManagerId,
    initialRequestedManagerId,
    initialLinkedSeedPayload,
    initialLinkedTeamName,
    autoSyncStaleDraft,
    resolveFormationFromPayload,
    copy.drafts.linkedDraftName,
    copy.drafts.defaultDraftName,
    copy.errors.saveFailed,
    dictionary.settings.fplId.unavailable,
  ]);

  // Direct `?id=` import bridge (e.g. from Homepage Command Hero):
  // auto-imports the requested FPL manager once so guests & returning users
  // land directly on their live 15-man squad with zero extra clicks.
  const appliedRequestedIdRef = useRef(false);
  useEffect(() => {
    if (
      appliedRequestedIdRef.current ||
      initialRequestedManagerId === null ||
      typeof window === "undefined"
    ) {
      return;
    }
    appliedRequestedIdRef.current = true;

    const cleanUrl = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has("id")) {
          params.delete("id");
          const qs = params.toString();
          window.history.replaceState(
            null,
            "",
            `${window.location.pathname}${qs ? `?${qs}` : ""}`
          );
        }
      } catch {
        // Ignore history restrictions
      }
    };

    if (initialLinkedSeedPayload?.sourceManagerId === initialRequestedManagerId) {
      cleanUrl();
      return;
    }

    setWelcomeModalOpen(false);
    setSyncingLinked(true);
    void (async () => {
      const res = await importManagerForPlanner(
        initialRequestedManagerId,
        false,
        dictionary.settings.fplId.unavailable
      );
      setSyncingLinked(false);
      cleanUrl();
      if (!res.ok) return;

      const draftName = res.seed.teamName
        ? format(copy.drafts.linkedDraftName, { team: res.seed.teamName })
        : copy.drafts.defaultDraftName;
      const draftId = isAuthenticated ? "pending-imported" : "local-1";
      const hydrated: SavedPlannerDraftDto = {
        id: draftId,
        name: draftName,
        formation: "3-4-3",
        isActive: true,
        updatedAt: new Date().toISOString(),
        payload: res.payload,
      };
      savedBaselineByIdRef.current.set(draftId, JSON.stringify(res.payload));
      setDrafts((prev) =>
        isAuthenticated
          ? [hydrated, ...prev.filter((d) => d.id !== draftId)]
          : [hydrated]
      );
      setActiveDraftId(draftId);
      setPayload(res.payload);
      setActiveGw(res.payload.baseGw);
      setIsDirty(false);
      if (!isAuthenticated) {
        writeGuestLocalDrafts([hydrated]);
        persistGuestManagerId(res.seed.managerId, res.seed.teamName || null);
      }
    })();
  }, [
    initialRequestedManagerId,
    initialLinkedSeedPayload,
    isAuthenticated,
    copy.drafts.linkedDraftName,
    copy.drafts.defaultDraftName,
    dictionary.settings.fplId.unavailable,
  ]);

  // Snapshot guest working draft and open Sign-In Required Dialog
  const triggerGuestAuthGate = useCallback(() => {
    const snapshot: SavedPlannerDraftDto[] = [
      {
        id: activeDraftId ?? "local-1",
        name: activeDraftName,
        formation: gwState.formationLabel,
        isActive: true,
        updatedAt: new Date().toISOString(),
        payload,
      },
    ];
    writeGuestLocalDrafts(snapshot);
    setAuthGateOpen(true);
  }, [activeDraftId, activeDraftName, gwState.formationLabel, payload]);

  const computeIsDirtyAgainstBaseline = useCallback(
    (draftId: string | null, candidate: PlannerDraftPayload): boolean => {
      if (!draftId) return true;
      const baseline = savedBaselineByIdRef.current.get(draftId);
      if (baseline === undefined) return true;
      return JSON.stringify(candidate) !== baseline;
    },
    []
  );

  // Manual Save Only: update in-memory draft + push step onto Undo history (zero auto-saving!)
  const commitPayload = useCallback(
    (nextPayload: PlannerDraftPayload) => {
      setHistory((prev) => ({
        past: [...prev.past.slice(-39), payload],
        future: [],
      }));
      setPayload(nextPayload);
      setIsDirty(computeIsDirtyAgainstBaseline(activeDraftId, nextPayload));

      setDrafts((prev) =>
        prev.map((d) =>
          d.id === activeDraftId
            ? {
                ...d,
                payload: nextPayload,
                updatedAt: new Date().toISOString(),
              }
            : d
        )
      );
    },
    [activeDraftId, computeIsDirtyAgainstBaseline, payload]
  );

  const handleUndo = useCallback(() => {
    if (history.past.length === 0) return;
    const prevPayload = history.past[history.past.length - 1]!;
    setHistory((prev) => ({
      past: prev.past.slice(0, -1),
      future: [payload, ...prev.future].slice(0, 40),
    }));
    setPayload(prevPayload);
    setIsDirty(computeIsDirtyAgainstBaseline(activeDraftId, prevPayload));
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === activeDraftId ? { ...d, payload: prevPayload } : d
      )
    );
  }, [activeDraftId, computeIsDirtyAgainstBaseline, history.past, payload]);

  const handleRedo = useCallback(() => {
    if (history.future.length === 0) return;
    const nextPayload = history.future[0]!;
    setHistory((prev) => ({
      past: [...prev.past.slice(-39), payload],
      future: prev.future.slice(1),
    }));
    setPayload(nextPayload);
    setIsDirty(computeIsDirtyAgainstBaseline(activeDraftId, nextPayload));
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === activeDraftId ? { ...d, payload: nextPayload } : d
      )
    );
  }, [activeDraftId, computeIsDirtyAgainstBaseline, history.future, payload]);

  // ── Draft Management Handlers (Auth-Gated for Guests) ─────────────────────
  const handleSaveCurrentDraft = async () => {
    if (!isAuthenticated) {
      triggerGuestAuthGate();
      return;
    }

    setSaving(true);
    const targetId =
      activeDraftId &&
      activeDraftId !== "pending-linked" &&
      !activeDraftId.startsWith("local-")
        ? activeDraftId
        : null;

    const res = await savePlannerDraft(
      {
        id: targetId,
        name: activeDraftName,
        formation: gwState.formationLabel,
        payload,
        makeActive: true,
      },
      copy.errors.saveFailed
    );
    setSaving(false);

    if (!res.ok) {
      toastError("planner-save-err", res.error);
      return;
    }

    for (const d of res.drafts) {
      savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
    }
    savedBaselineByIdRef.current.set(res.draft.id, JSON.stringify(payload));
    setIsDirty(false);
    setDrafts(res.drafts);
    setActiveDraftId(res.draft.id);
    toastSuccess(
      "planner-cloud-save",
      format(copy.drafts.savedToast, { name: res.draft.name })
    );
  };

  const handleSaveAsNewDraft = async (name: string) => {
    if (!isAuthenticated) {
      triggerGuestAuthGate();
      return;
    }

    setSaving(true);
    const res = await savePlannerDraft(
      {
        id: null,
        name,
        formation: gwState.formationLabel,
        payload,
        makeActive: true,
      },
      copy.errors.saveFailed
    );
    setSaving(false);
    if (!res.ok) {
      toastError("planner-new-err", res.error);
      return;
    }
    for (const d of res.drafts) {
      savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
    }
    savedBaselineByIdRef.current.set(res.draft.id, JSON.stringify(payload));
    setDrafts(res.drafts);
    setActiveDraftId(res.draft.id);
    setHistory({ past: [], future: [] });
    setIsDirty(false);
    toastSuccess("planner-new-cloud", format(copy.drafts.savedToast, { name }));
  };

  const handleSelectDraft = async (id: string) => {
    const target = drafts.find((d) => d.id === id);
    if (!target) return;

    // Restore from saved baseline if switching drafts so unsaved scratch edits don't linger
    const savedStr = savedBaselineByIdRef.current.get(target.id);
    const restoredPayload = savedStr
      ? (parsePlannerDraftPayload(JSON.parse(savedStr), baseGw) ?? target.payload)
      : target.payload;

    setActiveDraftId(target.id);
    setPayload(restoredPayload);
    setActiveGw(Math.max(baseGw, restoredPayload.baseGw));
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setHistory({ past: [], future: [] });
    setIsDirty(false);

    if (isPlannerDraftStaleForGw(restoredPayload, baseGw)) {
      autoSyncStaleDraft(
        { ...target, payload: restoredPayload },
        { fallbackManagerId: linkedManagerId ?? rememberedGuestManagerId }
      );
    }

    if (!isAuthenticated) {
      return;
    }

    if (!id.startsWith("local-") && id !== "pending-linked") {
      const res = await setActivePlannerDraft(id, copy.errors.saveFailed);
      if (res.ok) {
        for (const d of res.drafts) {
          savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
        }
        setDrafts(res.drafts);
      }
    }
  };

  const handleRenameDraft = async (id: string, name: string) => {
    if (!isAuthenticated) {
      triggerGuestAuthGate();
      return;
    }
    if (id.startsWith("local-")) {
      const updated = drafts.map((d) => (d.id === id ? { ...d, name } : d));
      setDrafts(updated);
      return;
    }
    const res = await renamePlannerDraft(id, name, copy.errors.saveFailed);
    if (res.ok) setDrafts(res.drafts);
    else toastError("planner-rename-err", res.error);
  };

  const handleDuplicateDraft = async (id: string) => {
    if (!isAuthenticated) {
      triggerGuestAuthGate();
      return;
    }
    const src = drafts.find((d) => d.id === id);
    if (!src) return;

    if (id.startsWith("local-")) {
      const saved = await savePlannerDraft(
        {
          id: null,
          name: format(copy.drafts.copySuffix, { name: src.name }),
          formation: src.formation,
          payload: structuredClone(src.payload),
          makeActive: true,
        },
        copy.errors.saveFailed
      );
      if (saved.ok) {
        setDrafts(saved.drafts);
        setActiveDraftId(saved.draft.id);
        setPayload(saved.draft.payload);
      }
      return;
    }

    const res = await duplicatePlannerDraft(id, copy.errors.saveFailed);
    if (!res.ok) {
      toastError("planner-dup-err", res.error);
      return;
    }
    for (const d of res.drafts) {
      savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
    }
    setDrafts(res.drafts);
    setActiveDraftId(res.draft.id);
    setPayload(res.draft.payload);
    setHistory({ past: [], future: [] });
    setIsDirty(false);
  };

  const handleDeleteDraft = async (id: string) => {
    if (!isAuthenticated) {
      triggerGuestAuthGate();
      return;
    }
    if (drafts.length <= 1) return;

    const res = await deletePlannerDraft(id, copy.errors.saveFailed);
    if (!res.ok) {
      toastError("planner-del-err", res.error);
      return;
    }
    for (const d of res.drafts) {
      savedBaselineByIdRef.current.set(d.id, JSON.stringify(d.payload));
    }
    setDrafts(res.drafts);
    const nextActive = res.drafts.find((d) => d.isActive) ?? res.drafts[0];
    if (nextActive) {
      setActiveDraftId(nextActive.id);
      setPayload(nextActive.payload);
      setHistory({ past: [], future: [] });
      setIsDirty(false);
    }
    toastSuccess("planner-del-cloud", copy.drafts.deletedToast);
  };

  const handleBuildTemplateSquad = async () => {
    const template = buildDefaultStarterDraft(dataset.players, baseGw);
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setActiveGw(baseGw);
    commitPayload(template);
    toastSuccess(
      "planner-template-ready",
      format(copy.drafts.templateToast, { gw: baseGw })
    );
  };

  const handleBuildEmptyScratch = async () => {
    const empty = buildEmptyScratchDraft(baseGw);
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setActiveGw(baseGw);
    commitPayload(empty);
  };

  const handleSyncLinkedTeam = async () => {
    const targetManagerId = syncTargetManagerId;
    if (!targetManagerId) {
      setImportModalOpen(true);
      return;
    }
    setSyncingLinked(true);
    const res = await importManagerForPlanner(
      targetManagerId,
      true,
      dictionary.settings.fplId.unavailable
    );
    setSyncingLinked(false);

    if (!res.ok) {
      toastError("planner-sync-err", res.error);
      return;
    }

    const syncedName = res.seed.teamName
      ? format(copy.drafts.linkedDraftName, { team: res.seed.teamName })
      : activeDraftName;

    if (!isAuthenticated) {
      const targetId = activeDraftId ?? "local-1";
      const syncedDraft: SavedPlannerDraftDto = {
        id: targetId,
        name: syncedName,
        formation: resolveFormationFromPayload(res.payload),
        isActive: true,
        updatedAt: new Date().toISOString(),
        payload: res.payload,
      };
      savedBaselineByIdRef.current.set(targetId, JSON.stringify(res.payload));
      setDrafts([syncedDraft]);
      setActiveDraftId(targetId);
      setPayload(res.payload);
      setHistory({ past: [], future: [] });
      setIsDirty(false);
      writeGuestLocalDrafts([syncedDraft]);
      persistGuestManagerId(res.seed.managerId, res.seed.teamName || null);
      setRememberedGuestManagerId(res.seed.managerId);
    } else {
      commitPayload(res.payload);
    }

    setActiveGw(res.payload.baseGw);
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    toastSuccess(
      "planner-synced",
      format(copy.importModal.importedToast, {
        team: res.seed.teamName || dictionary.settings.fplId.unnamedTeam,
        gw: res.payload.baseGw,
      })
    );
  };

  const handleImportedSquad = async (
    seed: PlannerManagerSeed,
    importedPayload: PlannerDraftPayload
  ) => {
    trackEvent("planner_import_team", { signedIn: isAuthenticated });
    if (!linkedManagerId && seed.managerId) {
      persistGuestManagerId(seed.managerId, seed.teamName || null);
      setRememberedGuestManagerId(seed.managerId);
    }
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setActiveGw(importedPayload.baseGw);

    if (!isAuthenticated) {
      const targetId = activeDraftId ?? "local-1";
      const importedName = seed.teamName
        ? format(copy.drafts.linkedDraftName, { team: seed.teamName })
        : activeDraftName;
      const importedDraft: SavedPlannerDraftDto = {
        id: targetId,
        name: importedName,
        formation: resolveFormationFromPayload(importedPayload),
        isActive: true,
        updatedAt: new Date().toISOString(),
        payload: importedPayload,
      };
      savedBaselineByIdRef.current.set(
        targetId,
        JSON.stringify(importedPayload)
      );
      setDrafts([importedDraft]);
      setActiveDraftId(targetId);
      setPayload(importedPayload);
      setHistory({ past: [], future: [] });
      setIsDirty(false);
      writeGuestLocalDrafts([importedDraft]);
      return;
    }

    commitPayload(importedPayload);
  };

  // ── Tactical Pitch & Transfer Handlers ────────────────────────────────────
  const handleToggleChip = (code: FplChipCode) => {
    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.chip = dec.chip === code ? null : code;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleRequestOptimizeTeam = () => {
    if (!gwState.isCompleteSquad || isOptimizingTeam) return;
    setIsOptimizingTeam(true);
    if (optimizeTimerRef.current !== null) {
      window.clearTimeout(optimizeTimerRef.current);
      optimizeTimerRef.current = null;
    }
    const targetGwSnap = effectiveGw;
    const payloadSnap = payload;
    const squadSnap = gwState.squad.map((s) => ({
      id: s.player.id,
      purchasePrice: s.purchasePrice,
    }));
    const currentStarterIds = gwState.starters.map((s) => s.player.id);
    const currentBenchIds = gwState.bench.map((b) => b.player.id);
    const currentCaptainId = gwState.captainId;
    const currentViceId = gwState.viceCaptainId;
    const currentRawXpts = gwState.rawGwXpts;
    const activeChipSnap = gwState.activeChip;
    const xiChipMode =
      activeChipSnap === "bboost"
        ? "bench_boost"
        : activeChipSnap === "3xc"
          ? "triple_captain"
          : "none";

    // Within the 3-GW rolling Doctor Suggest window, run Python FastAPI `/api/planner/optimize-xi`
    // in parallel with the sleek 620ms tactical pitch scan (with seamless local fallback).
    // Beyond the 3-GW window, solve directly with the local fixtures/FDR planner engine!
    const usePythonXi = isDoctorSuggestAvailableForGw(
      targetGwSnap,
      suggestBaseGw
    );
    const minScanDelay = new Promise<void>((resolve) => {
      optimizeTimerRef.current = window.setTimeout(() => {
        optimizeTimerRef.current = null;
        resolve();
      }, 620);
    });

    const apiPromise = usePythonXi
      ? fetch("/api/planner/optimize-xi", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            squad_player_ids: squadSnap.map((s) => s.id),
            gw: targetGwSnap,
            chip_mode: xiChipMode,
          }),
        })
          .then(async (res) => {
            if (!res.ok) return null;
            const json = (await res.json()) as {
              ok?: boolean;
            } & OptimizeXiApiResponse;
            if (
              !json.ok ||
              !Array.isArray(json.starting_xi) ||
              json.starting_xi.length !== 11 ||
              !Array.isArray(json.bench_order) ||
              json.bench_order.length !== 4
            ) {
              return null;
            }
            return json;
          })
          .catch(() => null)
      : Promise.resolve(null);

    void Promise.all([minScanDelay, apiPromise]).then(([, pythonXi]) => {
      const optimal: PlannerLineupPlan = pythonXi
        ? {
            starterIds: pythonXi.starting_xi.map((p) => p.player_id),
            benchIds: pythonXi.bench_order.map((p) => p.player_id),
            captainId: pythonXi.captain_id,
            viceCaptainId: pythonXi.vice_captain_id,
          }
        : optimizeLineupForSquad(
            squadSnap,
            playerMap,
            targetGwSnap,
            dataset.teamFixtures,
            dataset.clubHealthByTeamId
          );

      const curStartSet = new Set(currentStarterIds);
      const startersChanged = optimal.starterIds.some(
        (id) => !curStartSet.has(id)
      );
      const captainChanged = optimal.captainId !== currentCaptainId;
      const viceChanged = optimal.viceCaptainId !== currentViceId;
      const benchOrderChanged =
        optimal.benchIds.length === currentBenchIds.length &&
        optimal.benchIds.some((id, idx) => id !== currentBenchIds[idx]);
      const alreadyOptimal =
        !startersChanged &&
        !captainChanged &&
        !viceChanged &&
        !benchOrderChanged;

      setIsOptimizingTeam(false);
      if (alreadyOptimal) {
        showInlineBanner(
          format(copy.optimize.alreadyOptimal, { gw: targetGwSnap })
        );
        return;
      }

      const capMult = activeChipSnap === "3xc" ? 2 : 1;
      let optStartersXpts = 0;
      for (const id of optimal.starterIds) {
        const p = playerMap.get(id);
        if (!p) continue;
        const xp = getPlayerGwXpts(p, targetGwSnap);
        optStartersXpts += id === optimal.captainId ? xp * (1 + capMult) : xp;
      }
      const optBenchXpts = optimal.benchIds.reduce((sum, id) => {
        const p = playerMap.get(id);
        return sum + (p ? getPlayerGwXpts(p, targetGwSnap) : 0);
      }, 0);
      const optimalXpts =
        Math.round(
          (optStartersXpts + (activeChipSnap === "bboost" ? optBenchXpts : 0)) *
            10
        ) / 10;
      const xptsGain = Math.max(
        0,
        Math.round((optimalXpts - currentRawXpts) * 10) / 10
      );

      const nextDecisions = { ...payloadSnap.decisions };
      const dec = ensureGwDecision(nextDecisions, targetGwSnap);
      dec.lineup = optimal;
      nextDecisions[String(targetGwSnap)] = dec;
      commitPayload({ ...payloadSnap, decisions: nextDecisions });
      showInlineBanner(
        xptsGain > 0.05
          ? format(copy.optimize.appliedGainToast, {
              gw: targetGwSnap,
              pts: xptsGain.toFixed(1),
            })
          : format(copy.optimize.appliedToast, { gw: targetGwSnap })
      );
    });
  };

  const handleAutoCompleteSquad = () => {
    const currentMembers = gwState.squad.map((s) => ({
      id: s.player.id,
      purchasePrice: s.purchasePrice,
    }));
    const { squad, remainingBankTenths } = autoCompleteSquadWithinBudget({
      currentSquad: currentMembers,
      availableBankTenths: gwState.bankTenths,
      players: dataset.players,
      baseGw: effectiveGw,
      isFreeHit: gwState.activeChip === "freehit",
      teamFixtures: dataset.teamFixtures,
    });

    if (payload.origin === "scratch" && effectiveGw === payload.baseGw) {
      const initialLineup = optimizeLineupForSquad(
        squad,
        playerMap,
        effectiveGw,
        dataset.teamFixtures,
        dataset.clubHealthByTeamId
      );
      commitPayload({
        ...payload,
        initialSquad: squad,
        initialBank: remainingBankTenths,
        bankOverride: null,
        initialLineup,
        decisions: {
          ...payload.decisions,
          [String(effectiveGw)]: {
            transfers: [],
            chip: payload.decisions[String(effectiveGw)]?.chip ?? null,
            lineup: initialLineup,
          },
        },
      });
      return;
    }

    const existingSet = new Set(currentMembers.map((m) => m.id));
    const added = squad.filter((m) => !existingSet.has(m.id));
    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    for (const item of added) {
      dec.transfers = appendCollapsedMove(
        dec.transfers,
        { outId: 0, inId: item.id },
        playerMap
      );
    }
    dec.lineup = optimizeLineupForSquad(
      squad,
      playerMap,
      effectiveGw,
      dataset.teamFixtures,
      dataset.clubHealthByTeamId
    );
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleStartReplacePlayer = (playerId: number) => {
    setReplacingPlayerId(playerId);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setMarketTab("players");
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileMarketOpen(true);
    }
  };

  const handleAddEmptyPosition = (posId: FplPositionId, slotToken: number) => {
    setAddingPosId(posId);
    setAddingSlotToken(slotToken);
    setReplacingPlayerId(null);
    setMarketTab("players");
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileMarketOpen(true);
    }
  };

  const getRawSlotIds = () => ({
    starterIds: gwState.starterSlots.map((s) =>
      s.kind === "player" ? s.node.player.id : s.token
    ),
    benchIds: gwState.benchSlots.map((b) =>
      b.kind === "player" ? b.node.player.id : b.token
    ),
  });

  // Action Bridge from Ask Doctor: `/planner?askOut=a,b&askIn=c,d` previews recommended transfers cleanly.
  const appliedAskBridgeRef = useRef(false);
  useEffect(() => {
    if (appliedAskBridgeRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const rawOut = params.get("askOut");
    const rawIn = params.get("askIn");
    const rawChip = params.get("askChip");
    if (!rawOut || !rawIn) return;
    if (gwState.squad.length < 15) return;

    const askChip: "wildcard" | "freehit" | undefined =
      rawChip === "wildcard" || rawChip === "freehit" ? rawChip : undefined;

    const outIds = rawOut
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    const inIds = rawIn
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);

    if (outIds.length === 0 || outIds.length !== inIds.length) return;
    const squadSet = new Set(gwState.squad.map((s) => s.player.id));
    const pairs: PlannerTransferMove[] = [];
    for (let i = 0; i < outIds.length; i++) {
      const outId = outIds[i]!;
      const inId = inIds[i]!;
      if (squadSet.has(outId) && playerMap.has(inId) && outId !== inId) {
        pairs.push({ outId, inId });
      }
    }

    appliedAskBridgeRef.current = true;
    if (pairs.length > 0) {
      // Queue for explicit manager approval instead of mutating silently on page load
      setPendingAskSuggestion({
        moves: pairs,
        chipOverride: askChip,
        pairs: pairs.map((mv) => ({
          outName: playerMap.get(mv.outId)?.webName ?? String(mv.outId),
          inName: playerMap.get(mv.inId)?.webName ?? String(mv.inId),
        })),
      });
    }
    params.delete("askOut");
    params.delete("askIn");
    params.delete("askChip");
    const nextSearch = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gwState.squad]);

  const handleExecuteSwap = (outId: number, inId: number) => {
    if (outId === inId) return;
    const rawSlots = getRawSlotIds();
    const nextLineup = {
      starterIds: rawSlots.starterIds.map((id) => (id === outId ? inId : id)),
      benchIds: rawSlots.benchIds.map((id) => (id === outId ? inId : id)),
      captainId: gwState.captainId === outId ? inId : gwState.captainId,
      viceCaptainId:
        gwState.viceCaptainId === outId ? inId : gwState.viceCaptainId,
    };

    if (payload.origin === "scratch" && effectiveGw === payload.baseGw) {
      const inP = playerMap.get(inId);
      const outM = payload.initialSquad.find((m) => m.id === outId);
      const outP = playerMap.get(outId);
      if (inP && outM && outP) {
        const activeBaseBank = payload.bankOverride ?? payload.initialBank;
        const nextInitialSquad = payload.initialSquad.map((m) =>
          m.id === outId ? { id: inId, purchasePrice: inP.nowCost } : m
        );
        const nextBank = activeBaseBank + outM.purchasePrice - inP.nowCost;
        commitPayload({
          ...payload,
          initialSquad: nextInitialSquad,
          initialBank: nextBank,
          bankOverride: null,
          initialLineup: nextLineup,
        });
        setReplacingPlayerId(null);
        setAddingPosId(null);
        setAddingSlotToken(null);
        setMobileMarketOpen(false);
        return;
      }
    }

    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.transfers = appendCollapsedMove(
      dec.transfers,
      { outId, inId },
      playerMap
    );
    dec.lineup = nextLineup;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setMobileMarketOpen(false);
  };

  const handleExecuteComboMoves = (
    moves: ReadonlyArray<PlannerTransferMove>,
    options?: {
      chipOverride?: "wildcard" | "freehit";
      autoOptimizeLineup?: boolean;
      customLineup?: PlannerLineupPlan;
    }
  ) => {
    const validMoves = moves.filter(
      (m) => m.outId > 0 && m.inId > 0 && m.outId !== m.inId
    );
    if (validMoves.length === 0) return;

    const chipOverride = options?.chipOverride;
    const shouldOptimizeLineup = options?.autoOptimizeLineup === true;

    const replacementMap = new Map(validMoves.map((m) => [m.outId, m.inId]));
    const rawSlots = getRawSlotIds();
    const preservedLineup = {
      starterIds: rawSlots.starterIds.map(
        (id) => replacementMap.get(id) ?? id
      ),
      benchIds: rawSlots.benchIds.map((id) => replacementMap.get(id) ?? id),
      captainId:
        gwState.captainId !== null
          ? (replacementMap.get(gwState.captainId) ?? gwState.captainId)
          : null,
      viceCaptainId:
        gwState.viceCaptainId !== null
          ? (replacementMap.get(gwState.viceCaptainId) ?? gwState.viceCaptainId)
          : null,
    };

    // Only auto-optimize Starting XI & Captaincy when the manager explicitly opted in
    const nextLineup = shouldOptimizeLineup
      ? (options?.customLineup ??
        optimizeLineupForSquad(
          gwState.squad.map((s) => {
            const repId = replacementMap.get(s.player.id);
            if (!repId) {
              return { id: s.player.id, purchasePrice: s.purchasePrice };
            }
            const inP = playerMap.get(repId);
            return { id: repId, purchasePrice: inP?.nowCost ?? s.nowCost };
          }),
          playerMap,
          effectiveGw,
          dataset.teamFixtures,
          dataset.clubHealthByTeamId
        ))
      : preservedLineup;

    if (payload.origin === "scratch" && effectiveGw === payload.baseGw) {
      let nextInitialSquad = [...payload.initialSquad];
      let nextBank = payload.bankOverride ?? payload.initialBank;
      for (const mv of validMoves) {
        const inP = playerMap.get(mv.inId);
        const outM = nextInitialSquad.find((m) => m.id === mv.outId);
        if (!inP || !outM) continue;
        nextBank += outM.purchasePrice - inP.nowCost;
        nextInitialSquad = nextInitialSquad.map((m) =>
          m.id === mv.outId ? { id: mv.inId, purchasePrice: inP.nowCost } : m
        );
      }
      commitPayload({
        ...payload,
        initialSquad: nextInitialSquad,
        initialBank: nextBank,
        bankOverride: null,
        initialLineup: nextLineup,
      });
      setReplacingPlayerId(null);
      setAddingPosId(null);
      setAddingSlotToken(null);
      setMobileMarketOpen(false);
      showInlineBanner(copy.doctorSuggest.plans.appliedToast);
      return;
    }

    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    let updatedTransfers = [...dec.transfers];
    for (const mv of validMoves) {
      updatedTransfers = appendCollapsedMove(updatedTransfers, mv, playerMap);
    }
    dec.transfers = updatedTransfers;
    dec.lineup = nextLineup;
    if (chipOverride) {
      dec.chip = chipOverride;
    }
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
    setReplacingPlayerId(null);
    setAddingPosId(null);
    setAddingSlotToken(null);
    setMobileMarketOpen(false);
    showInlineBanner(copy.doctorSuggest.plans.appliedToast);
  };

  const handleExecuteAddEmpty = (inId: number) => {
    const inP = playerMap.get(inId);
    if (!inP) return;
    const inPos = (
      inP.position.id >= 1 && inP.position.id <= 4 ? inP.position.id : 3
    ) as FplPositionId;

    const rawSlots = getRawSlotIds();
    const starterIds = [...rawSlots.starterIds];
    const benchIds = [...rawSlots.benchIds];

    const matchesTargetToken = (id: number) =>
      addingSlotToken !== null &&
      id === addingSlotToken &&
      isEmptySlotToken(id) &&
      emptySlotPosFromToken(id) === inPos;

    let replaced = false;
    const sExact = starterIds.findIndex(matchesTargetToken);
    if (sExact !== -1) {
      starterIds[sExact] = inId;
      replaced = true;
    }
    if (!replaced) {
      const bExact = benchIds.findIndex(matchesTargetToken);
      if (bExact !== -1) {
        benchIds[bExact] = inId;
        replaced = true;
      }
    }
    if (!replaced) {
      const sAny = starterIds.findIndex(
        (id) => isEmptySlotToken(id) && emptySlotPosFromToken(id) === inPos
      );
      if (sAny !== -1) {
        starterIds[sAny] = inId;
        replaced = true;
      }
    }
    if (!replaced) {
      const bAny = benchIds.findIndex(
        (id) => isEmptySlotToken(id) && emptySlotPosFromToken(id) === inPos
      );
      if (bAny !== -1) {
        benchIds[bAny] = inId;
      }
    }

    const nextLineup = {
      starterIds,
      benchIds,
      captainId: gwState.captainId,
      viceCaptainId: gwState.viceCaptainId,
    };

    if (payload.origin === "scratch" && effectiveGw === payload.baseGw) {
      if (payload.initialSquad.some((m) => m.id === inId)) return;
      const activeBaseBank = payload.bankOverride ?? payload.initialBank;
      const nextSquad = [
        ...payload.initialSquad,
        { id: inId, purchasePrice: inP.nowCost },
      ];
      commitPayload({
        ...payload,
        initialSquad: nextSquad,
        initialBank: activeBaseBank - inP.nowCost,
        bankOverride: null,
        initialLineup: nextLineup,
      });
      setAddingPosId(null);
      setAddingSlotToken(null);
      setMobileMarketOpen(false);
      return;
    }

    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.transfers = appendCollapsedMove(
      dec.transfers,
      { outId: 0, inId },
      playerMap
    );
    dec.lineup = nextLineup;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
    setAddingPosId(null);
    setAddingSlotToken(null);
    setMobileMarketOpen(false);
  };

  const handleRemovePlayerToEmpty = (outId: number) => {
    const outP = playerMap.get(outId);
    const outPos = (
      outP && outP.position.id >= 1 && outP.position.id <= 4
        ? outP.position.id
        : 3
    ) as FplPositionId;
    const rawSlots = getRawSlotIds();
    const usedTokens = new Set<number>(
      [...rawSlots.starterIds, ...rawSlots.benchIds].filter((id) =>
        isEmptySlotToken(id)
      )
    );
    const emptyToken = allocateNextEmptySlotToken(outPos, usedTokens);
    const nextLineup = {
      starterIds: rawSlots.starterIds.map((id) =>
        id === outId ? emptyToken : id
      ),
      benchIds: rawSlots.benchIds.map((id) =>
        id === outId ? emptyToken : id
      ),
      captainId: gwState.captainId === outId ? null : gwState.captainId,
      viceCaptainId:
        gwState.viceCaptainId === outId ? null : gwState.viceCaptainId,
    };

    if (payload.origin === "scratch" && effectiveGw === payload.baseGw) {
      const target = payload.initialSquad.find((m) => m.id === outId);
      if (!target) return;
      const activeBaseBank = payload.bankOverride ?? payload.initialBank;
      const nextSquad = payload.initialSquad.filter((m) => m.id !== outId);
      commitPayload({
        ...payload,
        initialSquad: nextSquad,
        initialBank: activeBaseBank + target.purchasePrice,
        bankOverride: null,
        initialLineup: nextLineup,
      });
      return;
    }

    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.transfers = appendCollapsedMove(
      dec.transfers,
      { outId, inId: 0 },
      playerMap
    );
    dec.lineup = nextLineup;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleUndoPair = (outId: number, inId: number) => {
    const rawSlots = getRawSlotIds();
    const nextLineup = {
      starterIds: rawSlots.starterIds.map((id) => (id === inId ? outId : id)),
      benchIds: rawSlots.benchIds.map((id) => (id === inId ? outId : id)),
      captainId: gwState.captainId === inId ? outId : gwState.captainId,
      viceCaptainId:
        gwState.viceCaptainId === inId ? outId : gwState.viceCaptainId,
    };
    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.transfers = appendCollapsedMove(
      dec.transfers,
      { outId: inId, inId: outId },
      playerMap
    );
    dec.lineup = nextLineup;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleClearGwMoves = () => {
    const nextDecisions = { ...payload.decisions };
    delete nextDecisions[String(effectiveGw)];
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleResetAllPlan = () => {
    commitPayload({
      ...payload,
      bankOverride: null,
      ftOverride: null,
      decisions: {},
    });
  };

  const handleSwapStarterBench = (
    starterId: number,
    benchId: number
  ): boolean => {
    const nextLineup = swapStarterAndBenchInLineup(gwState, starterId, benchId);
    if (!nextLineup) return false;

    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.lineup = nextLineup;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
    return true;
  };

  const handleReorderBench = (firstId: number, secondId: number) => {
    const nextLineup = swapOutfieldBenchOrder(gwState, firstId, secondId);
    if (!nextLineup) return;

    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.lineup = nextLineup;
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleMakeCaptain = (playerId: number) => {
    const starterShapes = gwState.starters.map((s) => ({ id: s.player.id }));
    const swapped = swapCaptaincy(
      starterShapes,
      gwState.captainId ?? playerId,
      gwState.viceCaptainId ?? playerId,
      playerId
    );
    const rawSlots = getRawSlotIds();
    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.lineup = {
      starterIds: rawSlots.starterIds,
      benchIds: rawSlots.benchIds,
      captainId: swapped.captainId,
      viceCaptainId: swapped.viceCaptainId,
    };
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleMakeViceCaptain = (playerId: number) => {
    const starterShapes = gwState.starters.map((s) => ({ id: s.player.id }));
    const swapped = swapViceCaptaincy(
      starterShapes,
      gwState.captainId ?? playerId,
      gwState.viceCaptainId ?? playerId,
      playerId
    );
    const rawSlots = getRawSlotIds();
    const nextDecisions = { ...payload.decisions };
    const dec = ensureGwDecision(nextDecisions, effectiveGw);
    dec.lineup = {
      starterIds: rawSlots.starterIds,
      benchIds: rawSlots.benchIds,
      captainId: swapped.captainId,
      viceCaptainId: swapped.viceCaptainId,
    };
    nextDecisions[String(effectiveGw)] = dec;
    commitPayload({ ...payload, decisions: nextDecisions });
  };

  const handleApplyBalanceOverride = (
    ft: number | null,
    desiredRemainingBankTenths: number | null
  ) => {
    if (ft === null && desiredRemainingBankTenths === null) {
      if (payload.origin === "scratch") {
        const spentInBase = payload.initialSquad.reduce(
          (acc, m) => acc + m.purchasePrice,
          0
        );
        commitPayload({
          ...payload,
          ftOverride: null,
          bankOverride: null,
          initialBank: Math.max(0, 1000 - spentInBase),
        });
        return;
      }
      commitPayload({
        ...payload,
        ftOverride: null,
        bankOverride: null,
      });
      return;
    }

    const nextFt =
      ft !== null && ft !== payload.initialFreeTransfers ? ft : null;

    if (desiredRemainingBankTenths === null) {
      commitPayload({
        ...payload,
        ftOverride: nextFt,
      });
      return;
    }

    const currentStartBank = payload.bankOverride ?? payload.initialBank;
    const cumulativeNetSpend = currentStartBank - gwState.bankTenths;
    const adjustedStartBank = desiredRemainingBankTenths + cumulativeNetSpend;

    if (payload.origin === "scratch") {
      commitPayload({
        ...payload,
        ftOverride: nextFt,
        bankOverride: null,
        initialBank: adjustedStartBank,
      });
      return;
    }

    commitPayload({
      ...payload,
      ftOverride: nextFt,
      bankOverride:
        adjustedStartBank === payload.initialBank ? null : adjustedStartBank,
    });
  };

  const hasAnyChanges =
    Object.keys(payload.decisions).length > 0 ||
    payload.ftOverride !== null ||
    payload.bankOverride !== null;

  const dossierPlayer = useMemo(
    () => (dossierPlayerId ? (playerMap.get(dossierPlayerId) ?? null) : null),
    [dossierPlayerId, playerMap]
  );

  const dossierTeamFixtures = useMemo(() => {
    if (!dossierPlayer) return [];
    const byGw = dataset.teamFixtures[dossierPlayer.team.id] ?? {};
    return Object.values(byGw)
      .flat()
      .map((fx) => ({
        fixtureId: fx.fixtureId,
        gameweekId: fx.gameweekId,
        kickoffTime: fx.kickoffTime,
        opponent: {
          id: fx.opponentId,
          code: fx.opponentCode,
          shortName: fx.opponentShort,
        },
        isHome: fx.isHome,
        difficulty: fx.difficulty,
      }));
  }, [dossierPlayer, dataset.teamFixtures]);

  const boardBenchmarks = useMemo(() => {
    let maxPoints = 1;
    let maxMinutes = 1;
    let maxBonus = 1;
    let maxSaves = 1;
    let maxCleanSheets = 1;
    for (const p of dataset.players) {
      if (p.totalPoints > maxPoints) maxPoints = p.totalPoints;
      if (p.minutes > maxMinutes) maxMinutes = p.minutes;
      if ((p.bonus ?? 0) > maxBonus) maxBonus = p.bonus ?? 0;
      if ((p.saves ?? 0) > maxSaves) maxSaves = p.saves ?? 0;
      if ((p.cleanSheets ?? 0) > maxCleanSheets) {
        maxCleanSheets = p.cleanSheets ?? 0;
      }
    }
    return {
      maxPoints,
      maxMinutes,
      maxBonus,
      maxSaves,
      maxCleanSheets,
    };
  }, [dataset.players]);

  const allTeamNextFixtures = useMemo(() => {
    if (!comparePlayersOpen) return {};
    const out: Record<number, NextFixture[]> = {};
    for (const [teamKey, byGw] of Object.entries(dataset.teamFixtures)) {
      const teamId = Number(teamKey);
      const upcoming = Object.values(byGw)
        .flat()
        .filter((fx) => fx.gameweekId >= baseGw)
        .sort((a, b) => a.gameweekId - b.gameweekId)
        .map((fx) => ({
          fixtureId: fx.fixtureId,
          gameweekId: fx.gameweekId,
          kickoffTime: fx.kickoffTime,
          opponent: {
            id: fx.opponentId,
            code: fx.opponentCode,
            shortName: fx.opponentShort,
          },
          isHome: fx.isHome,
          difficulty: fx.difficulty,
        }));
      out[teamId] = upcoming;
    }
    return out;
  }, [comparePlayersOpen, dataset.teamFixtures, baseGw]);

  const isSquadMember = useCallback(
    (id: number) => gwState.squad.some((s) => s.player.id === id),
    [gwState.squad]
  );

  const renderNewPlanMenu = () => (
    <DropdownMenu dir={dirFor(locale)}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={copy.actions.newPlanMenuAria}
          aria-label={copy.actions.newPlanMenuAria}
          className="btn-lang-toggle inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-white focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none"
        >
          <Plus aria-hidden="true" className="size-4 text-pitch" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56 rounded-2xl border-border p-1.5 shadow-xl"
      >
        <DropdownMenuItem
          onSelect={() => setImportModalOpen(true)}
          className="cursor-pointer gap-2 rounded-xl px-2.5 py-2 text-xs font-bold"
        >
          <DownloadCloud
            aria-hidden="true"
            className="size-4 text-sky-strong"
          />
          <span>{copy.actions.loadYourFplTeam}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => void handleBuildTemplateSquad()}
          className="cursor-pointer gap-2 rounded-xl px-2.5 py-2 text-xs font-bold"
        >
          <Wand2 aria-hidden="true" className="size-4 text-pitch-strong" />
          <span>{copy.actions.startTemplateSquad}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => void handleBuildEmptyScratch()}
          className="cursor-pointer gap-2 rounded-xl px-2.5 py-2 text-xs font-bold"
        >
          <ClipboardList aria-hidden="true" className="size-4 text-navy" />
          <span>{copy.actions.createFromScratch}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="planner-scope pb-8">
      {/* 1. Balanced Broadcast Arena Header (2-row Mobile with full Drafts + Compare / 1-row Desktop) */}
      <section className="bg-hero-arena border-b border-white/10 text-white">
        <Container className="py-2.5 md:py-3.5">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                <h1 className="font-heading text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                  {copy.title}
                </h1>

                {payload.origin === "linked" && payload.sourceTeamName ? (
                  <span className="hidden max-w-44 truncate rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold text-white/90 sm:inline-block">
                    {format(copy.linkedTeamBadge, {
                      team: payload.sourceTeamName,
                    })}
                  </span>
                ) : payload.origin === "imported" && payload.sourceManagerId ? (
                  <span className="hidden max-w-48 truncate rounded-full border border-sky-bright/35 bg-sky-bright/15 px-2.5 py-0.5 text-xs font-bold text-sky-bright sm:inline-block">
                    {format(copy.importedTeamBadge, {
                      team:
                        payload.sourceTeamName ||
                        dictionary.settings.fplId.unnamedTeam,
                      id: payload.sourceManagerId,
                    })}
                  </span>
                ) : null}
              </div>

              {/* Mobile Top-End Labeled Sync FPL + New Plan (+) + Save Image (`< lg`) */}
              <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
                <button
                  type="button"
                  disabled={syncingLinked}
                  title={copy.actions.syncMyTeamDesktop}
                  aria-label={copy.actions.syncMyTeamDesktop}
                  onClick={handleSyncLinkedTeam}
                  className="btn-lang-toggle inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-[length:var(--text-action-micro)] font-extrabold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={
                      syncingLinked
                        ? "size-3.5 shrink-0 animate-spin text-pitch"
                        : "size-3.5 shrink-0 text-pitch"
                    }
                  />
                  <span>{copy.actions.syncMyTeam}</span>
                </button>

                {renderNewPlanMenu()}

                <SavePlannerImageDialog
                  gwState={gwState}
                  draftName={activeDraftName}
                  locale={locale}
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <PlannerDraftsBar
                locale={locale}
                isAuthenticated={isAuthenticated}
                drafts={localizedDrafts}
                activeDraftId={activeDraftId}
                activeDraftName={activeDraftName}
                isDirty={isDirty}
                saving={saving}
                onSelectDraft={handleSelectDraft}
                onSaveCurrent={handleSaveCurrentDraft}
                onSaveAsNew={handleSaveAsNewDraft}
                onRenameDraft={handleRenameDraft}
                onDuplicateDraft={handleDuplicateDraft}
                onDeleteDraft={handleDeleteDraft}
                onRequireAuth={triggerGuestAuthGate}
                onOpenCompare={() => {
                  if (!isAuthenticated) {
                    triggerGuestAuthGate();
                    return;
                  }
                  setCompareModalOpen(true);
                }}
              />

              {/* Desktop Sync FPL Team + New Plan (+) + Save Image CTAs (`lg+`) */}
              <div className="hidden items-center gap-1.5 lg:flex">
                <button
                  type="button"
                  disabled={syncingLinked}
                  title={copy.actions.syncMyTeamDesktop}
                  aria-label={copy.actions.syncMyTeamDesktop}
                  onClick={handleSyncLinkedTeam}
                  className="btn-lang-toggle inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold whitespace-nowrap text-white focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:outline-none"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={
                      syncingLinked
                        ? "size-4 animate-spin text-pitch"
                        : "size-4 text-pitch"
                    }
                  />
                  <span>{copy.actions.syncMyTeamDesktop}</span>
                </button>

                {renderNewPlanMenu()}

                <SavePlannerImageDialog
                  gwState={gwState}
                  draftName={activeDraftName}
                  locale={locale}
                />
              </div>
            </div>
          </div>
        </Container>
      </section>

      <Container className="mt-2.5 space-y-2.5 md:mt-4 md:space-y-3.5">
        {/* Syncing Linked FPL Squad Indicator */}
        {syncingLinked ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-pitch-strong/30 bg-pitch-soft px-3 py-2 text-xs font-extrabold text-pitch-strong">
            <Spinner className="size-4 text-pitch-strong" />
            <span>{copy.syncingLinked}</span>
          </div>
        ) : null}

        {/* Compact Dismissible Guest FPL ID Strip */}
        {!dismissedWelcome &&
        linkedManagerId === null &&
        payload.origin === "scratch" ? (
          <div className="bg-replacement-banner flex items-center justify-between gap-2 rounded-xl border border-white/12 px-3 py-2 text-white">
            <p className="min-w-0 truncate font-sans text-xs font-bold text-white">
              {copy.welcomeBar.guestTitle}
            </p>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 text-chip-name font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
              >
                <DownloadCloud aria-hidden="true" className="size-3.5" />
                <span>{copy.actions.importById}</span>
              </button>

              <button
                type="button"
                aria-label={dictionary.common.close}
                onClick={() => setDismissedWelcome(true)}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-white/70 transition-colors hover:bg-white/12 hover:text-white"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Partial Scratch Squad Auto-Complete Banner */}
        {!gwState.isCompleteSquad ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/35 bg-pitch-soft px-3 py-2">
            <span className="text-xs font-extrabold text-navy">
              {format(copy.pitch.warnings.incompleteSquad, {
                count: gwState.squad.length,
              })}
            </span>
            <button
              type="button"
              onClick={handleAutoCompleteSquad}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-navy px-3 text-xs font-extrabold text-pitch transition-colors hover:bg-navy-light"
            >
              <Wand2 aria-hidden="true" className="size-3.5" />
              <span>{copy.actions.autoComplete}</span>
            </button>
          </div>
        ) : null}

        {/* 2. Multi-GW Timeline & Single-Row 4-Metric Scoreboard */}
        <PlannerTimelineHud
          locale={locale}
          baseGw={Math.max(baseGw, payload.baseGw)}
          activeGw={effectiveGw}
          gameweeks={dataset.gameweeks}
          horizonMap={horizonMap}
          gwState={gwState}
          hasAnyChanges={hasAnyChanges}
          currentFtOverride={payload.ftOverride}
          currentBankOverride={payload.bankOverride}
          autoFt={payload.initialFreeTransfers}
          autoBank={payload.initialBank}
          onSelectGw={setActiveGw}
          onResetAll={handleResetAllPlan}
          onApplyBalanceOverride={handleApplyBalanceOverride}
        />

        {/* Compact Top GW Transfers Strip (Visible Right Above Pitch with Zero Collision) */}
        <PlannerTransfersReceipt
          locale={locale}
          gwState={gwState}
          teamFixtures={dataset.teamFixtures}
          onUndoPair={handleUndoPair}
          onClearGwMoves={handleClearGwMoves}
        />

        {/* Sleek Non-Blocking Inline Green Status Bar (Optimize Team / Applied Transfers) */}
        {inlineBanner ? (
          <div
            key={inlineBanner.seq}
            role="status"
            aria-live="polite"
            className="doctor-panel-enter flex items-center justify-between gap-2 rounded-xl border border-pitch-strong/35 bg-pitch-soft px-3 py-2 text-xs font-extrabold text-navy shadow-xs"
          >
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2
                aria-hidden="true"
                className="size-4 shrink-0 text-pitch-strong"
              />
              <span className="truncate">{inlineBanner.text}</span>
            </div>
            <button
              type="button"
              aria-label={dictionary.common.close}
              onClick={() => setInlineBanner(null)}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-navy/60 transition-colors hover:bg-navy/10 hover:text-navy"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        ) : null}

        {/* Pending Ask Doctor Suggestion Banner (Requires Explicit Approval Before Applying) */}
        {pendingAskSuggestion ? (
          <div className="doctor-plan-card doctor-panel-enter flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-pitch-strong/40 p-3">
            <div className="min-w-0 flex-1">
              <span className="block text-xs font-extrabold text-navy">
                {copy.optimize.askBridgeTitle}
              </span>
              <p className="mt-0.5 truncate text-chip-gw font-bold text-muted-foreground">
                {pendingAskSuggestion.pairs
                  .map((p) => `${p.outName} → ${p.inName}`)
                  .join(" · ")}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const req = pendingAskSuggestion;
                  setPendingAskSuggestion(null);
                  handleExecuteComboMoves(req.moves, {
                    chipOverride: req.chipOverride,
                    autoOptimizeLineup: false,
                  });
                }}
                className="btn-tactile-pitch inline-flex h-8 cursor-pointer items-center rounded-xl px-3 text-chip-gw font-extrabold"
              >
                {copy.optimize.askBridgeApply}
              </button>
              <button
                type="button"
                onClick={() => setPendingAskSuggestion(null)}
                className="inline-flex h-8 cursor-pointer items-center rounded-xl border border-border bg-white px-2.5 text-chip-gw font-bold text-navy/80 hover:bg-slate-100"
              >
                {copy.optimize.askBridgeDismiss}
              </button>
            </div>
          </div>
        ) : null}

        {/* 3. Main Asymmetric `7 + 5` Broadcast Workspace */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-5">
          {/* Start Column (7 cols): 4 Quick Actions + 3D Interactive Planner Pitch + Below-Pitch Schedule Tabs */}
          <div className="space-y-3 lg:col-span-7">
            <PlannerPitch
              locale={locale}
              gwState={gwState}
              chipRadar={chipRadar}
              showRadar={showChipRadar}
              onToggleRadar={() => setShowChipRadar((prev) => !prev)}
              canUndo={history.past.length > 0}
              canRedo={history.future.length > 0}
              replacingPlayerId={replacingPlayerId}
              onToggleChip={handleToggleChip}
              onJumpToGw={setActiveGw}
              onRequestOptimizeTeam={handleRequestOptimizeTeam}
              isOptimizingTeam={isOptimizingTeam}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onStartReplacePlayer={handleStartReplacePlayer}
              onAddEmptyPosition={handleAddEmptyPosition}
              onRemovePlayerToEmpty={handleRemovePlayerToEmpty}
              onSwapStarterBench={handleSwapStarterBench}
              onReorderBench={handleReorderBench}
              onMakeCaptain={handleMakeCaptain}
              onMakeViceCaptain={handleMakeViceCaptain}
              onOpenPlayerDossier={setDossierPlayerId}
              onOpenMobileMarket={() => {
                setMarketTab("players");
                if (typeof window !== "undefined" && window.innerWidth < 1024) {
                  setMobileMarketOpen(true);
                }
              }}
              onOpenSmartUpgrades={() => {
                setMarketTab("smart");
                if (typeof window !== "undefined" && window.innerWidth < 1024) {
                  setMobileMarketOpen(true);
                }
              }}
            />

            <PlannerScheduleTabs
              locale={locale}
              activeGw={effectiveGw}
              dataset={dataset}
            />
          </div>

          {/* End Column (5 cols Desktop Sticky): Searchable Market + Doctor Suggest */}
          <aside className="hidden lg:sticky lg:top-20 lg:col-span-5 lg:block">
            {!isMobileViewport ? (
              <PlannerMarketDock
                locale={locale}
                baseGw={suggestBaseGw}
                dataset={dataset}
                gwState={gwState}
                optimizerBundle={activeOptimizerBundle}
                isOptimizerLoading={isOptimizerLoading}
                optimizerError={activeOptimizerError}
                onRetryOptimizer={() => setOptimizerRetrySeq((s) => s + 1)}
                chipPreviewMode={chipPreviewMode}
                onChangeChipPreviewMode={setChipPreviewMode}
                doctorConstraints={doctorConstraints}
                onToggleDoctorLock={handleToggleDoctorLock}
                onToggleDoctorExclude={handleToggleDoctorExclude}
                onClearDoctorConstraints={handleClearDoctorConstraints}
                priceSignalsById={priceSignalsById}
                plannedChipsByGw={plannedChipsByGw}
                isFreeSetupGw={isFreeSetupGw}
                activeTab={marketTab}
                onTabChange={setMarketTab}
                replacingPlayerId={replacingPlayerId}
                addingPosId={addingPosId}
                onCancelContext={() => {
                  setReplacingPlayerId(null);
                  setAddingPosId(null);
                  setAddingSlotToken(null);
                }}
                onExecuteSwap={handleExecuteSwap}
                onExecuteComboMoves={handleExecuteComboMoves}
                onExecuteAddEmpty={handleExecuteAddEmpty}
                onOpenPlayerDossier={setDossierPlayerId}
                onJumpToGw={setActiveGw}
              />
            ) : null}
          </aside>
        </div>
      </Container>

      {/* Mobile Transfer Market & Doctor Suggest 90dvh Bottom Sheet (`< lg`) */}
      <Dialog open={mobileMarketOpen} onOpenChange={setMobileMarketOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[90dvh] max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-t-3xl rounded-b-none border-x-0 border-b-0 p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-w-none sm:h-[86dvh] sm:max-h-[86dvh] sm:max-w-xl sm:rounded-3xl"
        >
          <div className="bg-pitch-card shrink-0 border-b border-white/10 px-4 pt-2 pb-3 text-white sm:pt-3">
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/25 sm:hidden"
            />
            <div className="flex items-center justify-between gap-2">
              <DialogTitle className="flex items-center gap-2 font-sans text-sm font-extrabold text-white">
                {marketTab === "smart" ? (
                  <DoctorSuggestIcon className="size-4 text-pitch" />
                ) : null}
                <span>
                  {marketTab === "smart"
                    ? copy.actions.smartUpgradesMobile
                    : copy.actions.openMarketMobile}
                </span>
                <span className="rounded-md bg-white/12 px-1.5 py-0.5 font-heading text-chip-gw font-bold text-pitch tabular-nums">
                  {format(copy.timeline.gwFull, { gw: effectiveGw })}
                </span>
              </DialogTitle>
              <DialogDescription className="sr-only">
                {marketTab === "smart"
                  ? copy.market.smartSubtitle
                  : copy.market.searchPlaceholder}
              </DialogDescription>
              <DialogClose className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 hover:bg-white/20">
                <X aria-hidden="true" className="size-4" />
                <span className="sr-only">{dictionary.common.close}</span>
              </DialogClose>
            </div>
          </div>

          <PlannerMarketDock
            locale={locale}
            baseGw={suggestBaseGw}
            dataset={dataset}
            gwState={gwState}
            optimizerBundle={activeOptimizerBundle}
            isOptimizerLoading={isOptimizerLoading}
            optimizerError={activeOptimizerError}
            onRetryOptimizer={() => setOptimizerRetrySeq((s) => s + 1)}
            chipPreviewMode={chipPreviewMode}
            onChangeChipPreviewMode={setChipPreviewMode}
            doctorConstraints={doctorConstraints}
            onToggleDoctorLock={handleToggleDoctorLock}
            onToggleDoctorExclude={handleToggleDoctorExclude}
            onClearDoctorConstraints={handleClearDoctorConstraints}
            priceSignalsById={priceSignalsById}
            plannedChipsByGw={plannedChipsByGw}
            isFreeSetupGw={isFreeSetupGw}
            activeTab={marketTab}
            onTabChange={setMarketTab}
            replacingPlayerId={replacingPlayerId}
            addingPosId={addingPosId}
            onCancelContext={() => {
              setReplacingPlayerId(null);
              setAddingPosId(null);
              setAddingSlotToken(null);
            }}
            onExecuteSwap={handleExecuteSwap}
            onExecuteComboMoves={handleExecuteComboMoves}
            onExecuteAddEmpty={handleExecuteAddEmpty}
            onOpenPlayerDossier={(id) => {
              setMobileMarketOpen(false);
              setDossierPlayerId(id);
            }}
            onJumpToGw={setActiveGw}
            inModal
          />
        </DialogContent>
      </Dialog>

      {/* Interactive First-Visit / Guest Welcome Onboarding Dialog */}
      <PlannerOnboardingDialog
        open={welcomeModalOpen}
        onOpenChange={setWelcomeModalOpen}
        locale={locale}
        baseGw={baseGw}
        isAuthenticated={isAuthenticated}
        linkedManagerId={linkedManagerId}
        onImported={handleImportedSquad}
        onSyncLinked={() => {
          setWelcomeModalOpen(false);
          void handleSyncLinkedTeam();
        }}
        onStartTemplate={() => {
          setWelcomeModalOpen(false);
          void handleBuildTemplateSquad();
        }}
        onStartEmpty={() => {
          setWelcomeModalOpen(false);
          if (payload.initialSquad.length > 0) {
            void handleBuildEmptyScratch();
          }
        }}
      />

      {/* Sign-In Required Dialog for Guest Draft Saving */}
      <PlannerAuthGateDialog
        open={authGateOpen}
        onOpenChange={setAuthGateOpen}
        locale={locale}
      />

      {/* Import Any Public FPL ID Dialog */}
      <ImportPlannerTeamDialog
        open={importModalOpen}
        onOpenChange={setImportModalOpen}
        locale={locale}
        baseGw={baseGw}
        onImported={handleImportedSquad}
      />

      {/* Side-by-Side Draft Comparison Dialog */}
      <CompareDraftsDialog
        open={compareModalOpen}
        onOpenChange={setCompareModalOpen}
        drafts={localizedDrafts}
        activeDraftId={activeDraftId}
        activeGw={effectiveGw}
        dataset={dataset}
        locale={locale}
        onSwitchDraft={handleSelectDraft}
        onDuplicateCurrentDraft={() => {
          if (activeDraftId) {
            void handleDuplicateDraft(activeDraftId);
          }
        }}
      />

      {/* Full Broadcast Player Dossier Modal (`PlayerDialog` reused from `/players`) */}
      <PlayerDialog
        open={dossierPlayer !== null}
        player={dossierPlayer}
        initialHistory={null}
        teamFixtures={dossierTeamFixtures}
        inSquad={dossierPlayer ? isSquadMember(dossierPlayer.id) : false}
        locale={locale}
        onClose={() => setDossierPlayerId(null)}
        onFindReplacements={(p) => {
          setDossierPlayerId(null);
          if (isSquadMember(p.id)) {
            handleStartReplacePlayer(p.id);
          } else {
            setReplacingPlayerId(null);
            setAddingPosId(null);
            setAddingSlotToken(null);
            setMarketTab("players");
          }
        }}
        onComparePlayer={(playerId) => {
          setDossierPlayerId(null);
          setCompareSlotAId(playerId);
          setCompareSlotBId(null);
          setComparePlayersOpen(true);
        }}
      />

      {/* Head-to-Head Player Compare Modal (`PlayerCompareDialog` reused from `/players`) */}
      <PlayerCompareDialog
        open={comparePlayersOpen}
        onOpenChange={setComparePlayersOpen}
        rows={dataset.players}
        playerA={
          compareSlotAId ? (playerMap.get(compareSlotAId) ?? null) : null
        }
        playerB={
          compareSlotBId ? (playerMap.get(compareSlotBId) ?? null) : null
        }
        teamFixtures={allTeamNextFixtures}
        benchmarks={boardBenchmarks}
        locale={locale}
        onSelectSlotA={setCompareSlotAId}
        onSelectSlotB={setCompareSlotBId}
      />
    </div>
  );
}
