"use client";

import { ErrorState } from "@/components/error-state";

export default function SiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      digest={error.digest}
      errorMessage={error.message}
      onRetry={reset}
    />
  );
}