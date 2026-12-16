"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Lightweight, XSS-safe Markdown renderer tailored for Ask Doctor replies.
 * Supports bold spans, inline code, bullet lists, numbered lists, and paragraphs,
 * while wrapping signed deltas, prices, and Latin tokens in `<bdi dir="ltr">` so
 * Arabic RTL lines never invert `-4`, `+6.8`, `£15.8m`, or `MCI`.
 */

const INLINE_TOKEN_RE =
  /(\*\*[^*]+\*\*|`[^`]+`|[+-]?\d+(?:\.\d+)?%?|£\d+(?:\.\d+)?m?)/g;

function renderInlineSegment(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let partIdx = 0;

  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const token = match[0];
    if (idx > lastIdx) {
      nodes.push(text.slice(lastIdx, idx));
    }

    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${partIdx++}`}
          className="font-bold text-navy"
        >
          {renderInlineSegment(inner, `${keyPrefix}-bi-${partIdx}`)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${partIdx++}`}
          dir="ltr"
          className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-navy"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else {
      nodes.push(
        <bdi
          key={`${keyPrefix}-n-${partIdx++}`}
          dir="ltr"
          className="font-semibold tabular-nums"
        >
          {token}
        </bdi>
      );
    }

    lastIdx = idx + token.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }

  return nodes;
}

type ParsedBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] };

function parseMarkdownBlocks(raw: string): ParsedBlock[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: ParsedBlock[] = [];
  let currentPara: string[] = [];
  let currentList: { kind: "ul" | "ol"; items: string[] } | null = null;

  const flushPara = () => {
    if (currentPara.length > 0) {
      blocks.push({ kind: "paragraph", text: currentPara.join(" ").trim() });
      currentPara = [];
    }
  };

  const flushList = () => {
    if (currentList && currentList.items.length > 0) {
      blocks.push(currentList);
    }
    currentList = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }

    const ulMatch = line.match(/^(?:[*•●]\s+|-\s+|-(?=[^\d\s\-*]))(.*)$/);
    if (ulMatch?.[1]) {
      flushPara();
      if (!currentList || currentList.kind !== "ul") {
        flushList();
        currentList = { kind: "ul", items: [] };
      }
      currentList.items.push(ulMatch[1].trim());
      continue;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.*)$/);
    if (olMatch?.[1]) {
      flushPara();
      if (!currentList || currentList.kind !== "ol") {
        flushList();
        currentList = { kind: "ol", items: [] };
      }
      currentList.items.push(olMatch[1].trim());
      continue;
    }

    flushList();
    // Strip markdown heading prefixes cleanly without rendering oversized h1/h2s inside chat bubbles
    const headingClean = line.replace(/^#{1,4}\s+/, "");
    currentPara.push(headingClean);
  }

  flushPara();
  flushList();
  return blocks;
}

export function AskMarkdown({
  content,
  className,
}: {
  content: string;
  className?: string;
}) {
  const blocks = parseMarkdownBlocks(content);
  if (blocks.length === 0) return null;

  return (
    <div
      dir="auto"
      className={cn(
        "space-y-2.5 text-sm leading-relaxed text-slate-800 sm:text-base sm:leading-7",
        className
      )}
    >
      {blocks.map((block, bIdx) => {
        if (block.kind === "paragraph") {
          return (
            <p key={`p-${bIdx}`} className="text-pretty">
              {renderInlineSegment(block.text, `p-${bIdx}`)}
            </p>
          );
        }

        if (block.kind === "ul") {
          return (
            <ul
              key={`ul-${bIdx}`}
              className="space-y-1.5 ps-4 marker:text-pitch-strong"
            >
              {block.items.map((item, iIdx) => (
                <li key={`li-${bIdx}-${iIdx}`} className="list-disc">
                  {renderInlineSegment(item, `ul-${bIdx}-${iIdx}`)}
                </li>
              ))}
            </ul>
          );
        }

        return (
          <ol
            key={`ol-${bIdx}`}
            className="space-y-1.5 ps-5 marker:font-bold marker:text-navy"
          >
            {block.items.map((item, iIdx) => (
              <li key={`oli-${bIdx}-${iIdx}`} className="list-decimal">
                {renderInlineSegment(item, `ol-${bIdx}-${iIdx}`)}
              </li>
            ))}
          </ol>
        );
      })}
    </div>
  );
}
