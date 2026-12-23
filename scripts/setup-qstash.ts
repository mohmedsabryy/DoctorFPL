import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Creates (or overwrites) the QStash schedules that trigger `/api/cron/*`.
 *
 * Three schedules: bootstrap every 15 minutes, fixtures every 30 minutes, and
 * live every minute from 10:00 to 23:59 UTC. QStash schedules have a 1-minute
 * resolution ceiling (QStash API reference, verified 2026-09), so the
 * 30-second live freshness comes from dual polling INSIDE the route, not from
 * the schedule. QStash publishes with POST by default, but the routes are GET
 * handlers (like Vercel Cron), so each schedule declares `Upstash-Method: GET`
 * explicitly.
 *
 * The live window starts at 10:00 UTC to cover the earliest UK kickoff (12:30
 * BST / 11:30 GMT) with margin, and ends at 23:59 UTC because a late 21:00 UK
 * kickoff in winter (GMT = UTC) runs to ~23:30 UTC with the route's 150-minute
 * post-kickoff window — stopping at 21:59 would abandon the last two hours of
 * late matches mid-play. 14h x 60 = 840 triggers/day; with bootstrap (96) and
 * fixtures (48) the total is 984/day, inside the QStash free tier's 1,000/day.
 *
 * The live schedule sets `Upstash-Retries: 0`: its 30s poll cadence IS the
 * retry (see src/server/sync/live.ts), and retries would count as extra
 * messages during an FPL outage. The route itself gates on the real fixture
 * window, so out-of-window triggers are sub-second no-ops.
 *
 * Dry run by default — prints exactly what would be created. Run with
 * `--apply` once a deployment exists; applying needs QSTASH_TOKEN,
 * NEXT_PUBLIC_APP_URL and CRON_SECRET in the environment. The fixed schedule
 * ids make the call idempotent: running it twice overwrites, never duplicates.
 */

const QSTASH_API = "https://qstash.upstash.io/v2/schedules";

type Schedule = {
  id: string;
  path: string;
  cron: string;
  retries?: number;
};

const SCHEDULES: Schedule[] = [
  {
    id: "doctorfpl-bootstrap",
    path: "/api/cron/bootstrap",
    cron: "0 * * * *",
  },
  {
    id: "doctorfpl-fixtures",
    path: "/api/cron/fixtures",
    cron: "15 */2 * * *",
  },
  {
    id: "doctorfpl-live",
    path: "/api/cron/live",
    cron: "* 10-23 * * *",
    retries: 0,
  },
  {
    // Nightly instant price-change watcher right after 00:00 UTC flip (5/day)
    id: "doctorfpl-price-watch",
    path: "/api/cron/price-changes",
    cron: "2,6,12,20,35 0 * * *",
  },
  {
    // Pre-midnight 95%+ price warning checks (2/day)
    id: "doctorfpl-price-warn",
    path: "/api/cron/price-changes",
    cron: "0 21,22 * * *",
  },
  {
    // 24/7 15-min deadline reminder cadence (96/day; total = 979/day < 1,000 free cap)
    id: "doctorfpl-deadlines",
    path: "/api/cron/deadlines",
    cron: "*/15 * * * *",
    retries: 0,
  },
  {
    // Deadline-driven Market Odds + ClubElo sync (12/day; 95% are 0-credit no-ops via Pacing Governor)
    id: "doctorfpl-odds",
    path: "/api/cron/odds",
    cron: "30 */2 * * *",
    retries: 0,
  },
];

function scheduleHeaders(
  schedule: Schedule,
  token: string,
  cronSecret: string
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Upstash-Method": "GET",
    "Upstash-Cron": schedule.cron,
    "Upstash-Schedule-Id": schedule.id,
    "Upstash-Forward-Authorization": `Bearer ${cronSecret}`,
  };
  if (schedule.retries !== undefined) {
    headers["Upstash-Retries"] = String(schedule.retries);
  }
  return headers;
}

function redacted(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      key === "Authorization" || key === "Upstash-Forward-Authorization"
        ? value.replace(/^Bearer .+$/, "Bearer <redacted>")
        : value,
    ])
  );
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const token = process.env.QSTASH_TOKEN?.trim() ?? "";
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";

  for (const schedule of SCHEDULES) {
    const destination = appUrl
      ? `${appUrl}${schedule.path}`
      : `https://<NEXT_PUBLIC_APP_URL>${schedule.path}`;
    console.log(
      JSON.stringify(
        {
          method: "POST",
          url: `${QSTASH_API}/${destination}`,
          headers: redacted(scheduleHeaders(schedule, token, cronSecret)),
        },
        null,
        2
      )
    );
  }

  if (!apply) {
    console.log("\nDry run — nothing created. Re-run with --apply once deployed.");
    return;
  }

  if (!token || !appUrl || !cronSecret) {
    console.error(
      "Cannot apply: QSTASH_TOKEN, NEXT_PUBLIC_APP_URL and CRON_SECRET must all be set."
    );
    process.exitCode = 1;
    return;
  }

  for (const schedule of SCHEDULES) {
    const destination = `${appUrl}${schedule.path}`;
    const response = await fetch(`${QSTASH_API}/${destination}`, {
      method: "POST",
      headers: scheduleHeaders(schedule, token, cronSecret),
    });
    const body = await response.text();
    console.log(`[${schedule.id}] QStash responded ${response.status}: ${body}`);
    if (!response.ok) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
