"use client";

import { useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

const FPL_ID_DIAGRAM_SRC = "/images/fpl-id-howto.png";

export function FplIdDialog() {
  const [diagramAvailable, setDiagramAvailable] = useState(true);

  // Triggered from both the settings field and the signup flow, always inside a
  // locale, so the copy comes from the pathname.
  const pathname = usePathname();
  const segment = pathname.split("/")[1] ?? "";
  const locale = isLocale(segment) ? segment : DEFAULT_LOCALE;
  const copy = getDictionary(locale).settings.fplId;

  return (
    <Dialog>
      <DialogTrigger className="text-sm text-sky-strong underline underline-offset-2 hover:no-underline">
        {copy.howToFind}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.helpTitle}</DialogTitle>
          <DialogDescription>{copy.helpIntro}</DialogDescription>
        </DialogHeader>

        {/* Full sentences, one per step: the hostname, page names and NUMBER are
            read inside the sentence in Arabic too, so splitting around them
            would fix English word order into the markup. */}
        <ol className="space-y-3 text-sm text-navy">
          <li>
            <span className="font-semibold">1.</span> {copy.helpStep1}
          </li>
          <li>
            <span className="font-semibold">2.</span> {copy.helpStep2}
          </li>
          <li>
            <span className="font-semibold">3.</span> {copy.helpStep3}
          </li>
          <li>
            <span className="font-semibold">4.</span> {copy.helpStep4}
          </li>
        </ol>

        {diagramAvailable ? (
          <Image
            src={FPL_ID_DIAGRAM_SRC}
            alt={copy.helpImageAlt}
            width={640}
            height={360}
            className="h-auto w-full rounded-md border border-border"
            onError={() => setDiagramAvailable(false)}
          />
        ) : (
          <div className="flex h-36 items-center justify-center rounded-md border border-dashed border-border bg-muted text-sm text-muted-foreground">
            {copy.diagramComingSoon}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
