"use client";

import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toastSuccess } from "@/lib/toast";

export function ArticleShareButton({
  title,
  shareLabel,
  copiedToast,
}: {
  title: string;
  shareLabel: string;
  copiedToast: string;
}) {
  const handleShare = async () => {
    const url = window.location.href;
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {
        // User dismissed share sheet; fall through only if clipboard desired
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toastSuccess("article-link-copied", copiedToast);
    } catch {
      // Non-fatal
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleShare}
      className="gap-1.5 rounded-xl text-xs font-bold"
    >
      <Share2 aria-hidden="true" className="size-3.5" />
      <span>{shareLabel}</span>
    </Button>
  );
}
