import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import type { Locale } from "@/i18n/config";

/**
 * Clean Broadcast Stage loader for `/live` used by both `live/loading.tsx`
 * (instant client-side route transitions) and `<Suspense>` in `live/page.tsx`
 * (Next.js 15 streaming SSR).
 */
export function LivePageSkeleton({ locale }: { locale?: Locale } = {}) {
  return <DoctorFplPageLoader scene="live" locale={locale} />;
}
