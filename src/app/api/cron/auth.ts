/**
 * Shared-secret guard for every `/api/cron/*` route.
 *
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET` automatically once
 * CRON_SECRET is set; QStash schedules forward the same header (see
 * scripts/setup-qstash.ts). A missing secret means fail closed — never open.
 */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}
