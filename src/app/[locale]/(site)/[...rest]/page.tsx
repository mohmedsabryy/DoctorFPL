import { notFound } from "next/navigation";

/**
 * Catch-all fallback for unmatched paths inside `/[locale]/*` so any mistyped
 * URL renders the branded DoctorFPL 404 inside `SiteShell` (with HTTP 404).
 */
export default function CatchAllNotFoundPage() {
  notFound();
}
