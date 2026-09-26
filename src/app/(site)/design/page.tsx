import { ChevronDown } from "lucide-react";
import { FacebookMark, GoogleMark } from "@/components/brand-icons";
import { Badge, DataBadge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

/**
 * Internal component gallery — one page to review every primitive and variant.
 *
 * It exists so each component has a real consumer before Phase 2 needs it: a
 * component designed with no caller is a component whose API gets rebuilt on
 * first contact. It also makes review one page instead of six, and doubles as
 * living documentation.
 *
 * noindex, and not linked from anywhere. Decide before launch whether to keep it
 * or delete it.
 *
 * The table rows below are SAMPLE data, labelled as such — we have no FPL data
 * until Phase 1, and inventing plausible player statistics to look finished is
 * exactly the stale-data trap the frozen fixture snapshot was avoided for.
 */
export const metadata = {
  title: "Design system — DoctorFPL",
  robots: { index: false, follow: false },
};

const FDR = [1, 2, 3, 4, 5] as const;

// `as const` matters: it makes fdr a union of literals, so the template below
// narrows to the real token names instead of widening to string. That is what
// stops `--color-fdr-9` from ever compiling.
const SAMPLE_ROWS = [
  { name: "Sample Player A", team: "ARS", price: "£9.5m", form: "7.2", xpts: "8.1", fdr: 2, status: "available", statusLabel: "Fit" },
  { name: "Sample Player B", team: "MCI", price: "£12.9m", form: "6.8", xpts: "7.4", fdr: 4, status: "doubtful", statusLabel: "75%" },
  { name: "Sample Player C", team: "LIV", price: "£7.3m", form: "5.1", xpts: "6.0", fdr: 5, status: "out", statusLabel: "Out" },
] as const;

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="font-heading text-xl font-bold tracking-tight text-navy">
          {title}
        </h2>
        {note ? (
          <p className="mt-1 text-sm text-muted-foreground">{note}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export default function DesignPage() {
  return (
    <TooltipProvider>
      <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-12">
        <h1 className="font-heading text-display font-extrabold tracking-tight text-navy">
          Design system
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Every primitive and variant, in one place. Internal only — not linked,
          not indexed. The tokens themselves are documented in{" "}
          <code className="rounded-sm bg-muted px-1 py-0.5 text-xs">
            docs/02d-design-tokens.md
          </code>
          .
        </p>

        <div className="mt-12 flex flex-col gap-12">
          <Section
            title="Card"
            note="The surface was hand-rolled in ten places before this existed."
          >
            <Card>
              <CardTitle>Card title</CardTitle>
              <CardDescription>
                A one-line explanation of what this card is for.
              </CardDescription>
              <CardContent>
                <p className="text-sm text-navy">
                  Content sits 24px below the heading block, which is the same
                  rhythm the settings sections use.
                </p>
              </CardContent>
            </Card>
          </Section>

          <Section
            title="Badge"
            note="Chrome only. Nothing here uses the data palette."
          >
            <div className="flex flex-wrap items-center gap-3">
              <Badge>neutral</Badge>
              <Badge variant="outline">outline</Badge>
              <Badge variant="accent">accent</Badge>
              <Badge variant="danger">danger</Badge>
              <Badge variant="outline">AR missing</Badge>
            </div>
          </Section>

          <Section
            title="DataBadge"
            note="Colour is information, so it takes a token name instead of a variant."
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-xs text-muted-foreground">FDR</span>
                {FDR.map((value) => (
                  <DataBadge key={value} colour={`--color-fdr-${value}`}>
                    {value}
                  </DataBadge>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-16 text-xs text-muted-foreground">Status</span>
                <DataBadge colour="--color-status-available" ink="--color-navy">
                  Fit
                </DataBadge>
                <DataBadge colour="--color-status-doubtful" ink="--color-navy">
                  75%
                </DataBadge>
                <DataBadge colour="--color-status-midrisk" ink="--color-navy">
                  50%
                </DataBadge>
                <DataBadge colour="--color-status-highrisk">25%</DataBadge>
                <DataBadge colour="--color-status-out">Out</DataBadge>
              </div>
              <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
                The red FDR-4 stop cannot carry AA text against any foreground,
                which is why the real fixture grid always prints the opponent
                code alongside it. Colour is never the only carrier of meaning.
              </p>
            </div>
          </Section>

          <Section
            title="Brand marks"
            note="Third-party logos, unmodified. Shown at both candidate sizes so the one that reads best can be picked in a single pass — the buttons themselves are on /signin."
          >
            <div className="flex flex-col gap-6">
              <div className="flex items-center gap-8">
                <span className="w-24 text-xs text-muted-foreground">
                  20px (current)
                </span>
                <GoogleMark className="size-5" />
                <FacebookMark className="size-5" />
              </div>
              <div className="flex items-center gap-8">
                <span className="w-24 text-xs text-muted-foreground">
                  24px (larger)
                </span>
                <GoogleMark className="size-6" />
                <FacebookMark className="size-6" />
              </div>
              <div className="flex items-center gap-8">
                <span className="w-24 text-xs text-muted-foreground">
                  32px (for detail)
                </span>
                <GoogleMark className="size-8" />
                <FacebookMark className="size-8" />
              </div>
            </div>
          </Section>

          <Section title="Separator">
            <div className="flex flex-col gap-4">
              <p className="text-sm text-navy">Above</p>
              <Separator />
              <p className="text-sm text-navy">Below</p>
            </div>
          </Section>

          <Section
            title="Table"
            note="36px rows, sticky header, tabular numerals, sample data."
          >
            <TableContainer className="max-h-64">
              <Table>
                <TableCaption>Sample rows — not real player data.</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Form</TableHead>
                    <TableHead className="text-right">xPts</TableHead>
                    <TableHead className="text-center">FDR</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {SAMPLE_ROWS.map((row) => (
                    <TableRow key={row.name}>
                      <TableCell>{row.name}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {row.team}
                      </TableCell>
                      <TableCell className="text-right">{row.price}</TableCell>
                      <TableCell className="text-right">{row.form}</TableCell>
                      <TableCell className="text-right font-semibold">
                        {row.xpts}
                      </TableCell>
                      {/* Data colouring inside a cell, with no extra component:
                          a TableCell takes children like anything else. This is
                          the pattern the Fixtures, Players and FDR tables use. */}
                      <TableCell className="text-center">
                        <DataBadge colour={`--color-fdr-${row.fdr}`}>
                          {row.fdr}
                        </DataBadge>
                      </TableCell>
                      <TableCell>
                        <DataBadge
                          colour={`--color-status-${row.status}`}
                          ink={
                            row.status === "available" || row.status === "doubtful"
                              ? "--color-navy"
                              : "--color-white"
                          }
                        >
                          {row.statusLabel}
                        </DataBadge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Section>

          <Section
            title="Tooltip"
            note="Supplementary only — never the sole home of something actionable."
          >
            <div className="flex flex-wrap items-center gap-4">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="cursor-help border-b border-dashed border-border text-sm text-navy">
                    DEFCON
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  Defensive contribution points: awarded for reaching a threshold
                  of defensive actions in a match.
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm">
                    Hover the button
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Tooltips work on any trigger.</TooltipContent>
              </Tooltip>
            </div>
          </Section>

          <Section title="DropdownMenu" note="Keyboard navigable; hover uses the neutral accent.">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  Open menu
                  <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Account</DropdownMenuLabel>
                <DropdownMenuItem>Settings</DropdownMenuItem>
                <DropdownMenuItem>Copy manager ID</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger">Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </Section>
        </div>
      </div>
    </TooltipProvider>
  );
}
