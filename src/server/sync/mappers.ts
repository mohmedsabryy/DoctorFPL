import { Prisma } from "@prisma/client";
import {
  fixtureIsFinished,
  type FplElement,
  type FplElementType,
  type FplEvent,
  type FplFixture,
  type FplTeam,
} from "@/lib/fpl-types";

/**
 * Defensive coercion at the FPL -> Postgres boundary.
 *
 * FPL mixes types across fields ("7.5" strings for form/xG, numbers for
 * integers, nulls for "unknown"), so every helper degrades to a null or
 * fallback instead of throwing. Only impossible values — a gameweek with no
 * parseable deadline — fail the job; a half-written mirror is worse than a
 * loud failure.
 */

export function int(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;
}

export function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

export function dec(value: unknown): Prisma.Decimal | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Prisma.Decimal(value);
  }
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    return new Prisma.Decimal(trimmed);
  } catch {
    return null;
  }
}

function date(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

export function positionRow(type: FplElementType) {
  return {
    id: type.id,
    name: text(type.singular_name),
    // English-only Phase 1: the NOT NULL Arabic column carries the English
    // label (docs/04-phase1-data-pipeline.md §1, decision 1).
    nameAr: text(type.singular_name),
    shortName: text(type.singular_name_short),
  };
}

export function teamRow(team: FplTeam) {
  return {
    id: team.id,
    code: team.code,
    name: text(team.name),
    shortName: text(team.short_name),
    strength: int(team.strength),
    strengthAttackHome: int(team.strength_attack_home),
    strengthAttackAway: int(team.strength_attack_away),
    strengthDefHome: int(team.strength_defence_home),
    strengthDefAway: int(team.strength_defence_away),
    raw: team as unknown as Prisma.InputJsonValue,
  };
}

export function gameweekRow(event: FplEvent) {
  const deadline = date(event.deadline_time);
  if (!deadline) {
    throw new Error(`gameweek ${event.id} has no parseable deadline_time`);
  }

  return {
    id: event.id,
    // The name fallback is data stored in the mirror (Gameweek.name); UI
    // wording comes from the dictionary template, never from this column.
    // i18n-exempt: data fallback, never rendered from source.
    name: text(event.name, `Gameweek ${event.id}`),
    deadlineTime: deadline,
    finished: Boolean(event.finished),
    dataChecked: Boolean(event.data_checked),
    isCurrent: Boolean(event.is_current),
    isNext: Boolean(event.is_next),
    averageScore: num(event.average_entry_score),
    highestScore: num(event.highest_score),
  };
}

export function playerRow(element: FplElement) {
  return {
    id: element.id,
    code: element.code,
    firstName: text(element.first_name),
    secondName: text(element.second_name),
    webName: text(element.web_name),
    teamId: element.team,
    positionId: element.element_type,
    nowCost: int(element.now_cost),
    costChangeStart: int(element.cost_change_start),
    costChangeEvent: int(element.cost_change_event),
    status: text(element.status, "a"),
    chanceOfPlaying: num(element.chance_of_playing_next_round),
    news: text(element.news) || null,
    totalPoints: int(element.total_points),
    eventPoints: int(element.event_points),
    minutes: int(element.minutes),
    goalsScored: int(element.goals_scored),
    assists: int(element.assists),
    cleanSheets: int(element.clean_sheets),
    goalsConceded: int(element.goals_conceded),
    bonus: int(element.bonus),
    bps: int(element.bps),
    yellowCards: int(element.yellow_cards),
    redCards: int(element.red_cards),
    saves: int(element.saves),
    form: dec(element.form),
    pointsPerGame: dec(element.points_per_game),
    selectedByPercent: dec(element.selected_by_percent),
    ictIndex: dec(element.ict_index),
    expectedGoals: dec(element.expected_goals),
    expectedAssists: dec(element.expected_assists),
    expectedGoalInvolvements: dec(element.expected_goal_involvements),
    raw: element as unknown as Prisma.InputJsonValue,
  };
}

export function fixtureRow(fixture: FplFixture) {
  return {
    id: fixture.id,
    gameweekId: num(fixture.event),
    homeTeamId: fixture.team_h,
    awayTeamId: fixture.team_a,
    kickoffTime: date(fixture.kickoff_time),
    teamHDifficulty: num(fixture.team_h_difficulty),
    teamADifficulty: num(fixture.team_a_difficulty),
    homeScore: num(fixture.team_h_score),
    awayScore: num(fixture.team_a_score),
    finished: fixtureIsFinished(fixture),
    started: typeof fixture.started === "boolean" ? fixture.started : null,
    stats: fixture.stats as unknown as Prisma.InputJsonValue,
  };
}
