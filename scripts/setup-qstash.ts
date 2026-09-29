import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * Creates (or overwrites) the QStash schedule that triggers /api/cron/live.
 *
 * Dry run by default — prints exactly what would be created. Run with
 * `--apply` once a deployment exists; applying needs QSTASH_TOKEN,
 * NEXT_PUBLIC_APP_URL and CRON_SECRET in the environment. The fixed
 * schedule id makes the call idempotent: running it twice overwrites, never
 * duplicates.
 *
 * QStash schedules have a 1-minute resolution ceiling (QStash API reference,
 * verified 2026-09), so the 30-second freshness lives inside the route (dual
 * polling), not in the schedule. QStash publishes with POST by default, but
 * the route is a GET handler (like Vercel Cron), so the schedule must declare
 * `Upstash-Method: GET` explicitly. The cron window covers PL kickoff hours
 * (10:30-21:00 UTC) with margin; the route itself gates on the real fixture
 * window, so out-of-window triggers are sub-second no-ops.
 */

const QSTASH_API = "https://qstash.upstash.io/v2/schedules";
const SCHEDULE_ID = "doctorfpl-live";
const LIVE_CRON = "* 10-21 * * *";

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const token = process.env.QSTASH_TOKEN?.trim() ?? "";
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";

  const destination = appUrl
    ? `${appUrl}/api/cron/live`
    : "https://<NEXT_PUBLIC_APP_URL>/api/cron/live";

  console.log(
    JSON.stringify(
      {
        method: "POST",
        url: `${QSTASH_API}/${destination}`,
        headers: {
          Authorization: token ? "Bearer <redacted>" : "Bearer <QSTASH_TOKEN>",
          "Upstash-Method": "GET",
          "Upstash-Cron": LIVE_CRON,
          "Upstash-Schedule-Id": SCHEDULE_ID,
          "Upstash-Forward-Authorization": cronSecret
            ? "Bearer <redacted>"
            : "Bearer <CRON_SECRET>",
        },
      },
      null,
      2
    )
  );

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

  const response = await fetch(`${QSTASH_API}/${destination}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Upstash-Method": "GET",
      "Upstash-Cron": LIVE_CRON,
      "Upstash-Schedule-Id": SCHEDULE_ID,
      "Upstash-Forward-Authorization": `Bearer ${cronSecret}`,
    },
  });

  const body = await response.text();
  console.log(`\nQStash responded ${response.status}: ${body}`);
  if (!response.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
