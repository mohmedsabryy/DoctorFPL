import type { ReactNode } from "react";

/**
 * The heading block every data page opens with. Title left, page controls
 * (switchers, filters) right on desktop, stacked on mobile — the one layout
 * that lets a page add controls without re-deciding its header.
 */
export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {children ? (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </header>
  );
}
