"use client";

import { ErrorState } from "@/components/error-state";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="ar" dir="rtl">
      <body className="flex min-h-dvh flex-col bg-slate-50">
        <ErrorState
          digest={error.digest}
          errorMessage={error.message}
          onRetry={reset}
        />
      </body>
    </html>
  );
}
