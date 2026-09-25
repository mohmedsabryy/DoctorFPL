"use client";

import { useState } from "react";
import Image from "next/image";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const FPL_ID_DIAGRAM_SRC = "/images/fpl-id-howto.png";

export function FplIdDialog() {
  const [diagramAvailable, setDiagramAvailable] = useState(true);

  return (
    <Dialog>
      <DialogTrigger className="text-sm text-sky-strong underline underline-offset-2 hover:no-underline">
        How do I find this?
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Find your FPL Manager ID</DialogTitle>
          <DialogDescription>
            It is the number in your team&apos;s URL on the official site. It stays
            the same every season, so you only need to find it once.
          </DialogDescription>
        </DialogHeader>

        <ol className="space-y-3 text-sm text-navy">
          <li>
            <span className="font-semibold">1.</span> Sign in at{" "}
            <span className="font-mono text-xs">fantasy.premierleague.com</span>.
          </li>
          <li>
            <span className="font-semibold">2.</span> Open the{" "}
            <span className="font-medium">Points</span> or{" "}
            <span className="font-medium">Pick Team</span> page.
          </li>
          <li>
            <span className="font-semibold">3.</span> Look at the address bar. It
            ends with <span className="font-mono text-xs">/entry/NUMBER/event/…</span>.
          </li>
          <li>
            <span className="font-semibold">4.</span> That{" "}
            <span className="font-medium">NUMBER</span> is your Manager ID.
          </li>
        </ol>

        {diagramAvailable ? (
          <Image
            src={FPL_ID_DIAGRAM_SRC}
            alt="Screenshot showing the FPL Manager ID in the page address bar"
            width={640}
            height={360}
            className="h-auto w-full rounded-md border border-border"
            onError={() => setDiagramAvailable(false)}
          />
        ) : (
          <div className="flex h-36 items-center justify-center rounded-md border border-dashed border-border bg-muted text-sm text-muted-foreground">
            Diagram coming soon
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
