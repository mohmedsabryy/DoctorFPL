"use client";

import type { ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import { cn } from "@/lib/utils";

/**
 * Lightweight, XSS-safe Markdown renderer tailored for Ask Doctor replies.
 * Supports bold spans, inline code, bullet lists, numbered lists, and paragraphs,
 * explicitly locking RTL for Arabic and LTR for English (never fooled when an
 * Arabic reply begins with an English player name like "Haaland"), while
 * wrapping signed deltas, prices, and Latin tokens in `<bdi dir="ltr">` so
 * Arabic RTL lines never invert `-4`, `+6.8`, `£15.8m`, `HUL (H)`, or `Haaland`.
 */

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;

export function resolveAskTextDirection(
  text: string,
  locale: Locale,
  isStreaming = false
): "rtl" | "ltr" {
  const arabicCount = text.match(ARABIC_CHAR_RE)?.length ?? 0;
  if (arabicCount >= 2) return "rtl";

  const latinCount = text.match(LATIN_CHAR_RE)?.length ?? 0;
  if (locale === "ar") {
    // Stay RTL on /ar unless a genuine English-only sentence arrives, so Arabic
    // replies starting with an English player name ("Haaland هو...") never flip LTR.
    if (!isStreaming && arabicCount === 0 && latinCount >= 12) return "ltr";
    if (isStreaming && arabicCount === 0 && latinCount >= 32) return "ltr";
    return "rtl";
  }

  return "ltr";
}

const INLINE_TOKEN_LTR_RE =
  /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|@[A-Za-z0-9_]+|[+-]?£\d+(?:\.\d+)?m?|#\d[\d,]*|\d+(?:[-/]\d+)+|[+-]?\d[\d,]*(?:\.\d+)?%?)/g;

const INLINE_TOKEN_RTL_RE =
  /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|@[A-Za-z0-9_]+|[+-]?£\d+(?:\.\d+)?m?|#\d[\d,]*|\d+(?:[-/]\d+)+|[+-]?\d[\d,]*(?:\.\d+)?%?|[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F0-9_]*(?:[.'’-][A-Za-z\u00C0-\u024F0-9_]+)*(?:\s*(?:→|\+|\/|vs\.?)\s*[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F0-9_]*(?:[.'’-][A-Za-z\u00C0-\u024F0-9_]+)*|\s+[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F0-9_]*(?:[.'’-][A-Za-z\u00C0-\u024F0-9_]+)*)*(?:\s+\([A-Za-z0-9, /+-]+\))?)/g;

const NUMERIC_TOKEN_RE =
  /^(?:[+-]?£\d+(?:\.\d+)?m?|#\d[\d,]*|\d+(?:[-/]\d+)+|[+-]?\d[\d,]*(?:\.\d+)?%?)$/;

function renderInlineSegment(
  text: string,
  keyPrefix: string,
  isRtl: boolean
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let partIdx = 0;
  const tokenRe = isRtl ? INLINE_TOKEN_RTL_RE : INLINE_TOKEN_LTR_RE;

  for (const match of text.matchAll(tokenRe)) {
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
          {renderInlineSegment(inner, `${keyPrefix}-bi-${partIdx}`, isRtl)}
        </strong>
      );
    } else if (
      token.startsWith("*") &&
      token.endsWith("*") &&
      !token.startsWith("**") &&
      token.length > 2
    ) {
      const inner = token.slice(1, -1);
      nodes.push(
        <em key={`${keyPrefix}-em-${partIdx++}`} className="italic">
          {renderInlineSegment(inner, `${keyPrefix}-ei-${partIdx}`, isRtl)}
        </em>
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
    } else if (NUMERIC_TOKEN_RE.test(token)) {
      nodes.push(
        <bdi
          key={`${keyPrefix}-n-${partIdx++}`}
          dir="ltr"
          className="font-semibold tabular-nums"
        >
          {token}
        </bdi>
      );
    } else {
      nodes.push(
        <bdi key={`${keyPrefix}-l-${partIdx++}`} dir="ltr">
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

    const ulMatch = line.match(/^(?:[*•●]\s+|-\s+|-(?=[^\d\s-]))(.*)$/);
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
  locale,
  isStreaming = false,
  showCursor = false,
  className,
}: {
  content: string;
  locale: Locale;
  isStreaming?: boolean;
  showCursor?: boolean;
  className?: string;
}) {
  const blocks = parseMarkdownBlocks(content);
  if (blocks.length === 0) return null;

  const dir = resolveAskTextDirection(content, locale, isStreaming);
  const isRtl = dir === "rtl";
  const lastBlockIdx = blocks.length - 1;
  const cursorNode = showCursor ? (
    <span aria-hidden="true" className="ask-stream-cursor" />
  ) : null;

  return (
    <div
      dir={dir}
      className={cn(
        "space-y-2.5 text-start text-sm leading-relaxed text-slate-800 sm:text-base sm:leading-7",
        className
      )}
    >
      {blocks.map((block, bIdx) => {
        const isLastBlock = bIdx === lastBlockIdx;

        if (block.kind === "paragraph") {
          return (
            <p key={`p-${bIdx}`} className="text-pretty">
              {renderInlineSegment(block.text, `p-${bIdx}`, isRtl)}
              {isLastBlock ? cursorNode : null}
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
                  {renderInlineSegment(item, `ul-${bIdx}-${iIdx}`, isRtl)}
                  {isLastBlock && iIdx === block.items.length - 1
                    ? cursorNode
                    : null}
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
                {renderInlineSegment(item, `ol-${bIdx}-${iIdx}`, isRtl)}
                {isLastBlock && iIdx === block.items.length - 1
                  ? cursorNode
                  : null}
              </li>
            ))}
          </ol>
        );
      })}
    </div>
  );
}
