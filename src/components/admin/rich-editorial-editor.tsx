"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import ImageExtension from "@tiptap/extension-image";
import LinkExtension from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import TextAlign from "@tiptap/extension-text-align";
import Underline from "@tiptap/extension-underline";
import { NodeSelection } from "@tiptap/pm/state";
import {
  EditorContent,
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type Editor,
  type NodeViewProps,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  AlignCenter,
  AlignLeft,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Bold,
  Columns2,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pencil,
  Quote,
  Redo2,
  Rows2,
  SmilePlus,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  UserPlus,
  Users,
} from "lucide-react";
import { PlayerSpotlightModal } from "@/components/admin/player-spotlight-modal";
import { StaticPitchImageModal } from "@/components/admin/static-pitch-image-modal";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  PlayerSpotlightCardConfig,
  StaticPitchSnapshotConfig,
} from "@/lib/content-types";
import { computeBalancedPairFractions } from "@/lib/editorial-split";
import { normalizeSocialPastedHtml } from "@/lib/social-paste";
import { toastError, toastSuccess } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { PitchBuilderPlayerOption } from "@/server/services/content";

type ImageSizeOption = "sm" | "md" | "full";
type ImageAlignOption = "start" | "center" | "end";

type PitchModalIntent =
  | "insertSingle"
  | "editSingle"
  | "pairBesideSingle"
  | "newPairStep1"
  | "newPairStep2"
  | "editPairFirst"
  | "editPairSecond";

type GeneratedPitchPayload = {
  url: string;
  width: number;
  height: number;
  alt: string;
  config: StaticPitchSnapshotConfig;
};

type GeneratedSpotPayload = {
  url: string;
  width: number;
  height: number;
  alt: string;
  config: PlayerSpotlightCardConfig;
};

type UploadedImagePayload = {
  url: string;
  width: number | null;
  height: number | null;
};

type SelectedSingleImageState = {
  src: string;
  alt: string;
  width: string | null;
  height: string | null;
  size: ImageSizeOption;
  align: ImageAlignOption;
  pitchSnapshot: string | null;
  pitchConfigRaw: string | null;
  playerSpot: string | null;
  playerSpotConfigRaw: string | null;
  canMergeWithNext: boolean;
};

type SelectedPairState = {
  srcA: string;
  altA: string;
  widthA: string | null;
  heightA: string | null;
  pitchSnapshotA: string | null;
  pitchConfigRawA: string | null;
  playerSpotA: string | null;
  playerSpotConfigRawA: string | null;
  srcB: string;
  altB: string;
  widthB: string | null;
  heightB: string | null;
  pitchSnapshotB: string | null;
  pitchConfigRawB: string | null;
  playerSpotB: string | null;
  playerSpotConfigRawB: string | null;
};

function readImageFileDimensions(
  file: File
): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);
      resolve(w > 0 && h > 0 ? { width: w, height: h } : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

const QUICK_FPL_EMOJIS = [
  "🚨",
  "🔥",
  "⚡",
  "🎯",
  "🏆",
  "⚽",
  "👑",
  "💎",
  "💰",
  "📈",
  "📉",
  "👀",
  "🤔",
  "😍",
  "🤩",
  "😂",
  "🫡",
  "😭",
  "💀",
  "❤️",
  "💚",
  "💙",
  "⭐",
  "✅",
  "❌",
  "⏳",
  "🎙️",
  "💡",
  "📌",
  "📢",
  "🧠",
  "🛡️",
  "🚀",
  "👏",
  "🙌",
  "🤝",
  "💪",
  "🔄",
  "🔝",
  "📊",
] as const;

const EditorialImage = ImageExtension.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute("width"),
        renderHTML: (attrs) => (attrs.width ? { width: attrs.width } : {}),
      },
      height: {
        default: null,
        parseHTML: (el) => el.getAttribute("height"),
        renderHTML: (attrs) => (attrs.height ? { height: attrs.height } : {}),
      },
      size: {
        default: "full",
        parseHTML: (el) => el.getAttribute("data-size") || "full",
        renderHTML: (attrs) =>
          attrs.size && attrs.size !== "full"
            ? { "data-size": String(attrs.size) }
            : {},
      },
      align: {
        default: "center",
        parseHTML: (el) => el.getAttribute("data-align") || "center",
        renderHTML: (attrs) =>
          attrs.align && attrs.align !== "center"
            ? { "data-align": String(attrs.align) }
            : {},
      },
      pitchSnapshot: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-pitch-snapshot"),
        renderHTML: (attrs) =>
          attrs.pitchSnapshot
            ? { "data-pitch-snapshot": String(attrs.pitchSnapshot) }
            : {},
      },
      pitchConfig: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-pitch-config"),
        renderHTML: (attrs) =>
          attrs.pitchConfig
            ? { "data-pitch-config": String(attrs.pitchConfig) }
            : {},
      },
      playerSpot: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-player-spot"),
        renderHTML: (attrs) =>
          attrs.playerSpot
            ? { "data-player-spot": String(attrs.playerSpot) }
            : {},
      },
      playerSpotConfig: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-player-spot-config"),
        renderHTML: (attrs) =>
          attrs.playerSpotConfig
            ? { "data-player-spot-config": String(attrs.playerSpotConfig) }
            : {},
      },
    };
  },
});

function parsePositiveDim(raw: unknown): number {
  const parsed = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function EditorialImagePairView(props: NodeViewProps) {
  const attrs = props.node.attrs as {
    srcA?: string;
    altA?: string;
    widthA?: string | number | null;
    heightA?: string | number | null;
    pitchSnapshotA?: string | null;
    playerSpotA?: string | null;
    srcB?: string;
    altB?: string;
    widthB?: string | number | null;
    heightB?: string | number | null;
    pitchSnapshotB?: string | null;
    playerSpotB?: string | null;
  };

  const srcA = String(attrs.srcA ?? "");
  const srcB = String(attrs.srcB ?? "");

  const [loadedA, setLoadedA] = useState<{
    src: string;
    w: number;
    h: number;
  } | null>(null);
  const [loadedB, setLoadedB] = useState<{
    src: string;
    w: number;
    h: number;
  } | null>(null);

  const wA =
    (loadedA?.src === srcA ? loadedA.w : 0) ||
    parsePositiveDim(attrs.widthA) ||
    (attrs.playerSpotA === "true"
      ? 1080
      : attrs.pitchSnapshotA === "true"
        ? 1080
        : 0);
  const hA =
    (loadedA?.src === srcA ? loadedA.h : 0) ||
    parsePositiveDim(attrs.heightA) ||
    (attrs.playerSpotA === "true"
      ? 1080
      : attrs.pitchSnapshotA === "true"
        ? 1120
        : 0);
  const wB =
    (loadedB?.src === srcB ? loadedB.w : 0) ||
    parsePositiveDim(attrs.widthB) ||
    (attrs.playerSpotB === "true"
      ? 1080
      : attrs.pitchSnapshotB === "true"
        ? 1080
        : 0);
  const hB =
    (loadedB?.src === srcB ? loadedB.h : 0) ||
    parsePositiveDim(attrs.heightB) ||
    (attrs.playerSpotB === "true"
      ? 1080
      : attrs.pitchSnapshotB === "true"
        ? 1120
        : 0);

  const fractions = computeBalancedPairFractions(wA, hA, wB, hB);
  const pairStyle = fractions
    ? ({
        "--pair-ratio-a": fractions.frA,
        "--pair-ratio-b": fractions.frB,
      } as CSSProperties)
    : undefined;

  const handleSelectPair = () => {
    if (typeof props.getPos !== "function") return;
    const pos = props.getPos();
    if (typeof pos === "number") {
      const tr = props.editor.state.tr.setSelection(
        NodeSelection.create(props.editor.state.doc, pos)
      );
      props.editor.view.dispatch(tr);
    }
  };

  return (
    <NodeViewWrapper
      as="div"
      data-image-pair="true"
      data-image-pair-editor="true"
      data-selected={props.selected ? "true" : undefined}
      contentEditable={false}
      onClick={handleSelectPair}
      style={pairStyle}
      className="cursor-pointer select-none"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={srcA}
        alt={String(attrs.altA ?? "")}
        width={parsePositiveDim(attrs.widthA) || undefined}
        height={parsePositiveDim(attrs.heightA) || undefined}
        data-pitch-snapshot={
          attrs.pitchSnapshotA === "true" ? "true" : undefined
        }
        data-player-spot={attrs.playerSpotA === "true" ? "true" : undefined}
        draggable={false}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > 0) {
            setLoadedA({
              src: srcA,
              w: el.naturalWidth,
              h: el.naturalHeight,
            });
          }
        }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={srcB}
        alt={String(attrs.altB ?? "")}
        width={parsePositiveDim(attrs.widthB) || undefined}
        height={parsePositiveDim(attrs.heightB) || undefined}
        data-pitch-snapshot={
          attrs.pitchSnapshotB === "true" ? "true" : undefined
        }
        data-player-spot={attrs.playerSpotB === "true" ? "true" : undefined}
        draggable={false}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > 0) {
            setLoadedB({
              src: srcB,
              w: el.naturalWidth,
              h: el.naturalHeight,
            });
          }
        }}
      />
    </NodeViewWrapper>
  );
}

const EditorialImagePair = Node.create({
  name: "imagePair",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      srcA: { default: "" },
      altA: { default: "" },
      widthA: { default: null },
      heightA: { default: null },
      pitchSnapshotA: { default: null },
      pitchConfigA: { default: null },
      playerSpotA: { default: null },
      playerSpotConfigA: { default: null },
      srcB: { default: "" },
      altB: { default: "" },
      widthB: { default: null },
      heightB: { default: null },
      pitchSnapshotB: { default: null },
      pitchConfigB: { default: null },
      playerSpotB: { default: null },
      playerSpotConfigB: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-image-pair="true"]',
        getAttrs: (el) => {
          if (!(el instanceof HTMLElement)) return false;
          const imgs = el.querySelectorAll("img");
          if (imgs.length < 2) return false;
          return {
            srcA: imgs[0]?.getAttribute("src") ?? "",
            altA: imgs[0]?.getAttribute("alt") ?? "",
            widthA: imgs[0]?.getAttribute("width"),
            heightA: imgs[0]?.getAttribute("height"),
            pitchSnapshotA: imgs[0]?.getAttribute("data-pitch-snapshot"),
            pitchConfigA: imgs[0]?.getAttribute("data-pitch-config"),
            playerSpotA: imgs[0]?.getAttribute("data-player-spot"),
            playerSpotConfigA: imgs[0]?.getAttribute("data-player-spot-config"),
            srcB: imgs[1]?.getAttribute("src") ?? "",
            altB: imgs[1]?.getAttribute("alt") ?? "",
            widthB: imgs[1]?.getAttribute("width"),
            heightB: imgs[1]?.getAttribute("height"),
            pitchSnapshotB: imgs[1]?.getAttribute("data-pitch-snapshot"),
            pitchConfigB: imgs[1]?.getAttribute("data-pitch-config"),
            playerSpotB: imgs[1]?.getAttribute("data-player-spot"),
            playerSpotConfigB: imgs[1]?.getAttribute("data-player-spot-config"),
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const attrsA: Record<string, string> = {
      src: String(node.attrs.srcA ?? ""),
      alt: String(node.attrs.altA ?? ""),
    };
    if (node.attrs.widthA) {
      attrsA.width = String(node.attrs.widthA);
    }
    if (node.attrs.heightA) {
      attrsA.height = String(node.attrs.heightA);
    }
    if (node.attrs.pitchSnapshotA === "true") {
      attrsA["data-pitch-snapshot"] = "true";
    }
    if (node.attrs.pitchConfigA) {
      attrsA["data-pitch-config"] = String(node.attrs.pitchConfigA);
    }
    if (node.attrs.playerSpotA === "true") {
      attrsA["data-player-spot"] = "true";
    }
    if (node.attrs.playerSpotConfigA) {
      attrsA["data-player-spot-config"] = String(node.attrs.playerSpotConfigA);
    }

    const attrsB: Record<string, string> = {
      src: String(node.attrs.srcB ?? ""),
      alt: String(node.attrs.altB ?? ""),
    };
    if (node.attrs.widthB) {
      attrsB.width = String(node.attrs.widthB);
    }
    if (node.attrs.heightB) {
      attrsB.height = String(node.attrs.heightB);
    }
    if (node.attrs.pitchSnapshotB === "true") {
      attrsB["data-pitch-snapshot"] = "true";
    }
    if (node.attrs.pitchConfigB) {
      attrsB["data-pitch-config"] = String(node.attrs.pitchConfigB);
    }
    if (node.attrs.playerSpotB === "true") {
      attrsB["data-player-spot"] = "true";
    }
    if (node.attrs.playerSpotConfigB) {
      attrsB["data-player-spot-config"] = String(node.attrs.playerSpotConfigB);
    }

    return ["div", { "data-image-pair": "true" }, ["img", attrsA], ["img", attrsB]];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EditorialImagePairView);
  },
});

type PlayerCardNodeOptions = {
  getPlayer: (id: number) => PitchBuilderPlayerOption | undefined;
  isArabic: boolean;
  removeLabel: string;
  priceMetaTemplate: string;
  ptsTemplate: string;
  nextLabel: string;
};

function EditorialPlayerCardView(props: NodeViewProps) {
  const pid = Number(props.node.attrs.playerId ?? 0);
  const opts = props.extension.options as PlayerCardNodeOptions;
  const p = opts.getPlayer(pid);

  const handleSelectCard = () => {
    if (typeof props.getPos !== "function") return;
    const pos = props.getPos();
    if (typeof pos === "number") {
      const tr = props.editor.state.tr.setSelection(
        NodeSelection.create(props.editor.state.doc, pos)
      );
      props.editor.view.dispatch(tr);
    }
  };

  const displayName = p
    ? opts.isArabic && p.webNameAr
      ? p.webNameAr
      : p.webName
    : String(pid);
  const priceMeta = p
    ? format(opts.priceMetaTemplate, {
        team: p.teamShort,
        pos: p.positionShort,
        price: (p.nowCost / 10).toFixed(1),
      })
    : "";
  const ptsText = p ? format(opts.ptsTemplate, { pts: p.totalPoints }) : "";

  return (
    <NodeViewWrapper
      as="div"
      data-player-card-editor="true"
      contentEditable={false}
      onClick={handleSelectCard}
      className={cn(
        "my-3 flex cursor-pointer items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 transition-all select-none",
        props.selected
          ? "border-action bg-sky-soft/35 ring-2 ring-action/25"
          : "border-slate-200 bg-slate-50/90 hover:border-slate-300"
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {p ? (
          <PlayerImage
            code={p.code}
            alt=""
            size={110}
            className="size-10 shrink-0 rounded-xl border border-slate-200 bg-white object-cover object-top"
          />
        ) : null}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {p ? (
              <TeamBadge
                code={p.teamCode}
                shortName={p.teamShort}
                className="size-4 shrink-0"
              />
            ) : null}
            <p className="truncate text-sm font-extrabold text-navy">
              {displayName}
            </p>
          </div>
          {p ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-600">
              <span dir="ltr">{priceMeta}</span>
              <span>·</span>
              <span>{ptsText}</span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {p?.nextOpponentLabel ? (
          <span
            dir="ltr"
            className="rounded-lg bg-navy px-2 py-1 text-micro font-extrabold text-pitch"
          >
            {opts.nextLabel} {p.nextOpponentLabel}
          </span>
        ) : null}
        <button
          type="button"
          title={opts.removeLabel}
          aria-label={opts.removeLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            props.deleteNode();
          }}
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-danger/25 bg-danger/10 text-danger transition-colors hover:bg-danger hover:text-white"
        >
          <Trash2 aria-hidden="true" className="size-3.5" />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

const EditorialPlayerCard = Node.create<PlayerCardNodeOptions>({
  name: "playerCard",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      getPlayer: () => undefined,
      isArabic: true,
      removeLabel: "",
      priceMetaTemplate: "{team} · {pos} · £{price}m",
      ptsTemplate: "{pts}",
      nextLabel: "",
    };
  },

  addAttributes() {
    return {
      playerId: {
        default: 0,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-player-card="true"]',
        getAttrs: (el) => {
          if (!(el instanceof HTMLElement)) return false;
          const id = Number(el.getAttribute("data-player-id") ?? 0);
          if (!Number.isInteger(id) || id <= 0) return false;
          return { playerId: id };
        },
      },
    ];
  },

  renderHTML({ node }) {
    return [
      "div",
      {
        "data-player-card": "true",
        "data-player-id": String(node.attrs.playerId ?? ""),
      },
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EditorialPlayerCardView);
  },
});

function findNextMergeableImageRootIndex(
  doc: Editor["state"]["doc"],
  fromRootIndex: number
): number | null {
  for (let i = fromRootIndex + 1; i < doc.childCount; i += 1) {
    const child = doc.child(i);
    if (child.type.name === "paragraph" && child.content.size === 0) {
      continue;
    }
    if (child.type.name === "image") {
      return i;
    }
    return null;
  }
  return null;
}

/**
 * Inserts a block node (`image` or `imagePair`) WITHOUT ever overwriting an
 * active `NodeSelection` (such as a previously inserted pitch snapshot), and
 * always appends an editable `<p>` after it so the Admin can write text below
 * or insert unlimited additional pitches/images anywhere in the post.
 */
function insertBlockWithoutOverwriting(
  ed: Editor,
  blockNode: Record<string, unknown>
) {
  const { selection } = ed.state;
  if (selection instanceof NodeSelection) {
    const insertPos = selection.to;
    ed.chain()
      .focus()
      .insertContentAt(insertPos, [blockNode, { type: "paragraph" }])
      .run();
    return;
  }

  ed.chain()
    .focus()
    .insertContent([blockNode, { type: "paragraph" }])
    .run();
}

function moveSelectedRootBlock(editor: Editor, direction: "up" | "down") {
  const { state, view } = editor;
  const { selection, doc } = state;
  const rootIndex = selection.$from.index(0);
  const blockCount = doc.childCount;
  if (rootIndex < 0 || rootIndex >= blockCount) return;

  const targetNode = doc.child(rootIndex);
  let blockStart = 0;
  for (let i = 0; i < rootIndex; i += 1) {
    blockStart += doc.child(i).nodeSize;
  }
  const blockEnd = blockStart + targetNode.nodeSize;

  if (direction === "up") {
    if (rootIndex === 0) return;
    const prevNode = doc.child(rootIndex - 1);
    const insertPos = blockStart - prevNode.nodeSize;
    let tr = state.tr.delete(blockStart, blockEnd);
    tr = tr.insert(insertPos, targetNode);
    tr = tr.setSelection(NodeSelection.create(tr.doc, insertPos));
    view.dispatch(tr.scrollIntoView());
  } else {
    if (rootIndex >= blockCount - 1) return;
    const nextNode = doc.child(rootIndex + 1);
    let tr = state.tr.delete(blockStart, blockEnd);
    const insertPos = blockStart + nextNode.nodeSize;
    tr = tr.insert(insertPos, targetNode);
    tr = tr.setSelection(NodeSelection.create(tr.doc, insertPos));
    view.dispatch(tr.scrollIntoView());
  }
}

export function RichEditorialEditor({
  locale,
  contentDir,
  initialHtml,
  placeholder,
  defaultGameweekId,
  players,
  onChange,
}: {
  locale: Locale;
  contentDir: "rtl" | "ltr";
  initialHtml: string;
  placeholder: string;
  defaultGameweekId: number | null;
  players: PitchBuilderPlayerOption[];
  onChange: (html: string) => void;
}) {
  const dict = getDictionary(locale);
  const copy = dict.admin.editor;
  const tb = copy.toolbar;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pairInputRef = useRef<HTMLInputElement | null>(null);
  const addPhotoBesideInputRef = useRef<HTMLInputElement | null>(null);
  const replaceSideInputRef = useRef<HTMLInputElement | null>(null);
  const replaceSideTargetRef = useRef<"first" | "second">("first");
  const pendingFirstPairRef = useRef<UploadedImagePayload | null>(null);
  const pendingFirstPitchRef = useRef<GeneratedPitchPayload | null>(null);
  const pendingFirstSpotRef = useRef<GeneratedSpotPayload | null>(null);
  const pairAnchorRangeRef = useRef<{
    from: number;
    to: number;
    src: string;
    alt: string;
    width: string | null;
    height: string | null;
    pitchSnapshot: string | null;
    pitchConfig: string | null;
    playerSpot: string | null;
    playerSpotConfig: string | null;
  } | null>(null);
  const editTargetRangeRef = useRef<{ from: number; to: number } | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [pitchModalOpen, setPitchModalOpen] = useState(false);
  const [pitchIntent, setPitchIntent] =
    useState<PitchModalIntent>("insertSingle");
  const [editingPitchConfig, setEditingPitchConfig] =
    useState<StaticPitchSnapshotConfig | null>(null);

  const [spotModalOpen, setSpotModalOpen] = useState(false);
  const [spotIntent, setSpotIntent] =
    useState<PitchModalIntent>("insertSingle");
  const [editingSpotConfig, setEditingSpotConfig] =
    useState<PlayerSpotlightCardConfig | null>(null);

  const selectedNodePosRef = useRef<number | null>(null);
  const [selectedImageState, setSelectedImageState] =
    useState<SelectedSingleImageState | null>(null);
  const [selectedPairState, setSelectedPairState] =
    useState<SelectedPairState | null>(null);
  const [selectedPlayerCardId, setSelectedPlayerCardId] = useState<
    number | null
  >(null);

  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );
  const playerMapRef = useRef(playerMap);
  useEffect(() => {
    playerMapRef.current = playerMap;
  }, [playerMap]);

  const uploadSingleImageFile = useCallback(
    async (file: File): Promise<UploadedImagePayload | null> => {
      setIsUploading(true);
      try {
        const dims = await readImageFileDimensions(file);
        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", "editorial");
        if (dims) {
          formData.append("width", String(dims.width));
          formData.append("height", String(dims.height));
        }

        const res = await fetch("/api/admin/upload", {
          method: "POST",
          body: formData,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          media?: { url: string; width?: number | null; height?: number | null };
        };

        if (!res.ok || !json.ok || !json.media?.url) {
          if (json.error === "invalid_file_type") {
            toastError("editor-upload-type", copy.uploadErrorType);
          } else if (json.error === "file_too_large") {
            toastError("editor-upload-size", copy.uploadErrorSize);
          } else {
            toastError("editor-upload-error", copy.uploadErrorGeneric);
          }
          return null;
        }

        return {
          url: json.media.url,
          width: json.media.width ?? dims?.width ?? null,
          height: json.media.height ?? dims?.height ?? null,
        };
      } catch {
        toastError("editor-upload-error", copy.uploadErrorGeneric);
        return null;
      } finally {
        setIsUploading(false);
      }
    },
    [copy.uploadErrorGeneric, copy.uploadErrorSize, copy.uploadErrorType]
  );

  const syncSelectionState = useCallback((ed: Editor) => {
    const { selection, doc } = ed.state;

    if (selection instanceof NodeSelection) {
      const node = selection.node;
      selectedNodePosRef.current = selection.from;

      if (node.type.name === "image") {
        const attrs = node.attrs as {
          src?: string;
          alt?: string;
          width?: string | number | null;
          height?: string | number | null;
          size?: string;
          align?: string;
          pitchSnapshot?: string | null;
          pitchConfig?: string | null;
          playerSpot?: string | null;
          playerSpotConfig?: string | null;
        };
        const sz: ImageSizeOption =
          attrs.size === "sm" || attrs.size === "md" ? attrs.size : "full";
        const al: ImageAlignOption =
          attrs.align === "start" || attrs.align === "end"
            ? attrs.align
            : "center";

        const rootIndex = selection.$from.index(0);
        const nextImgRootIndex = findNextMergeableImageRootIndex(
          doc,
          rootIndex
        );

        setSelectedImageState({
          src: attrs.src ?? "",
          alt: attrs.alt ?? "",
          width: attrs.width ? String(attrs.width) : null,
          height: attrs.height ? String(attrs.height) : null,
          size: sz,
          align: al,
          pitchSnapshot: attrs.pitchSnapshot === "true" ? "true" : null,
          pitchConfigRaw:
            attrs.pitchSnapshot === "true" && attrs.pitchConfig
              ? attrs.pitchConfig
              : null,
          playerSpot: attrs.playerSpot === "true" ? "true" : null,
          playerSpotConfigRaw:
            attrs.playerSpot === "true" && attrs.playerSpotConfig
              ? attrs.playerSpotConfig
              : null,
          canMergeWithNext: nextImgRootIndex !== null,
        });
        setSelectedPairState(null);
        setSelectedPlayerCardId(null);
        return;
      }

      if (node.type.name === "imagePair") {
        const attrs = node.attrs as {
          srcA?: string;
          altA?: string;
          widthA?: string | number | null;
          heightA?: string | number | null;
          pitchSnapshotA?: string | null;
          pitchConfigA?: string | null;
          playerSpotA?: string | null;
          playerSpotConfigA?: string | null;
          srcB?: string;
          altB?: string;
          widthB?: string | number | null;
          heightB?: string | number | null;
          pitchSnapshotB?: string | null;
          pitchConfigB?: string | null;
          playerSpotB?: string | null;
          playerSpotConfigB?: string | null;
        };
        setSelectedImageState(null);
        setSelectedPlayerCardId(null);
        setSelectedPairState({
          srcA: attrs.srcA ?? "",
          altA: attrs.altA ?? "",
          widthA: attrs.widthA ? String(attrs.widthA) : null,
          heightA: attrs.heightA ? String(attrs.heightA) : null,
          pitchSnapshotA: attrs.pitchSnapshotA === "true" ? "true" : null,
          pitchConfigRawA:
            attrs.pitchSnapshotA === "true" && attrs.pitchConfigA
              ? attrs.pitchConfigA
              : null,
          playerSpotA: attrs.playerSpotA === "true" ? "true" : null,
          playerSpotConfigRawA:
            attrs.playerSpotA === "true" && attrs.playerSpotConfigA
              ? attrs.playerSpotConfigA
              : null,
          srcB: attrs.srcB ?? "",
          altB: attrs.altB ?? "",
          widthB: attrs.widthB ? String(attrs.widthB) : null,
          heightB: attrs.heightB ? String(attrs.heightB) : null,
          pitchSnapshotB: attrs.pitchSnapshotB === "true" ? "true" : null,
          pitchConfigRawB:
            attrs.pitchSnapshotB === "true" && attrs.pitchConfigB
              ? attrs.pitchConfigB
              : null,
          playerSpotB: attrs.playerSpotB === "true" ? "true" : null,
          playerSpotConfigRawB:
            attrs.playerSpotB === "true" && attrs.playerSpotConfigB
              ? attrs.playerSpotConfigB
              : null,
        });
        return;
      }

      if (node.type.name === "playerCard") {
        setSelectedImageState(null);
        setSelectedPairState(null);
        setSelectedPlayerCardId(Number(node.attrs.playerId ?? 0) || null);
        return;
      }
    }

    selectedNodePosRef.current = null;
    setSelectedImageState(null);
    setSelectedPairState(null);
    setSelectedPlayerCardId(null);
  }, []);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      Underline,
      LinkExtension.configure({
        openOnClick: false,
        autolink: true,
      }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
        alignments: ["start", "center", "end"],
      }),
      Placeholder.configure({
        placeholder,
      }),
      EditorialImage.configure({
        inline: false,
        allowBase64: false,
      }),
      EditorialImagePair,
      EditorialPlayerCard.configure({
        getPlayer: (id: number) => playerMapRef.current.get(id),
        isArabic: contentDir === "rtl",
        removeLabel: tb.imgRemove,
        priceMetaTemplate: dict.news.playerPriceMeta,
        ptsTemplate: dict.news.inlinePlayerPtsLabel,
        nextLabel: dict.news.inlinePlayerNextLabel,
      }),
    ],
    content: initialHtml ? normalizeSocialPastedHtml(initialHtml) : "",
    editorProps: {
      attributes: {
        dir: contentDir,
        class: "editorial-prose",
      },
      transformPastedHTML: (html) => normalizeSocialPastedHtml(html),
      handleClickOn: (view, _pos, node, nodePos) => {
        if (
          node.type.name === "image" ||
          node.type.name === "imagePair" ||
          node.type.name === "playerCard"
        ) {
          const tr = view.state.tr.setSelection(
            NodeSelection.create(view.state.doc, nodePos)
          );
          view.dispatch(tr);
          return true;
        }
        return false;
      },
      handleDOMEvents: {
        click: (view, event) => {
          const target = event.target;
          if (!(target instanceof HTMLElement)) return false;
          if (
            target.closest('[data-player-card-editor="true"]') ||
            target.closest('[data-image-pair-editor="true"]')
          ) {
            return false;
          }

          const pairEl = target.closest('div[data-image-pair="true"]');
          const imgEl =
            !pairEl && target.tagName === "IMG" ? target : null;
          const blockEl = pairEl ?? imgEl;
          if (!blockEl) return false;

          try {
            const rawPos = view.posAtDOM(blockEl, 0);
            const directNode = view.state.doc.nodeAt(rawPos);
            const resolvedPos =
              directNode &&
              (directNode.type.name === "image" ||
                directNode.type.name === "imagePair")
                ? rawPos
                : rawPos - 1;
            const targetNode = view.state.doc.nodeAt(resolvedPos);
            if (
              targetNode &&
              (targetNode.type.name === "image" ||
                targetNode.type.name === "imagePair")
            ) {
              const tr = view.state.tr.setSelection(
                NodeSelection.create(view.state.doc, resolvedPos)
              );
              view.dispatch(tr);
              return true;
            }
          } catch {
            return false;
          }
          return false;
        },
      },
      handlePaste: (_view, event) => {
        const htmlClip = event.clipboardData?.getData("text/html") ?? "";
        const plainClip = event.clipboardData?.getData("text/plain") ?? "";
        if (!htmlClip && !plainClip) {
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of items) {
            if (item.type.startsWith("image/")) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                void uploadSingleImageFile(file).then((uploaded) => {
                  if (uploaded && editor) {
                    insertBlockWithoutOverwriting(editor, {
                      type: "image",
                      attrs: {
                        src: uploaded.url,
                        width: uploaded.width,
                        height: uploaded.height,
                      },
                    });
                  }
                });
                return true;
              }
            }
          }
        }
        return false;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (moved) return false;
        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) return false;
        const imageFiles = Array.from(files).filter((f) =>
          f.type.startsWith("image/")
        );
        if (imageFiles.length === 0) return false;
        event.preventDefault();

        if (imageFiles.length >= 2) {
          void Promise.all([
            uploadSingleImageFile(imageFiles[0]!),
            uploadSingleImageFile(imageFiles[1]!),
          ]).then(([imgA, imgB]) => {
            if (imgA && imgB && editor) {
              insertBlockWithoutOverwriting(editor, {
                type: "imagePair",
                attrs: {
                  srcA: imgA.url,
                  widthA: imgA.width,
                  heightA: imgA.height,
                  srcB: imgB.url,
                  widthB: imgB.width,
                  heightB: imgB.height,
                },
              });
            }
          });
          return true;
        }

        void uploadSingleImageFile(imageFiles[0]!).then((uploaded) => {
          if (uploaded && editor) {
            insertBlockWithoutOverwriting(editor, {
              type: "image",
              attrs: {
                src: uploaded.url,
                width: uploaded.width,
                height: uploaded.height,
              },
            });
          }
        });
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
      syncSelectionState(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      syncSelectionState(ed);
    },
  });

  const handleSetLink = () => {
    if (!editor) return;
    const prev = (editor.getAttributes("link").href as string | undefined) ?? "";
    const url = window.prompt(tb.linkPrompt, prev);
    if (url === null) return;
    const trimmed = url.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    editor
      .chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href: trimmed })
      .run();
  };

  const handleInsertEmoji = (emoji: string) => {
    if (!editor) return;
    editor.chain().focus().insertContent(emoji).run();
    setEmojiOpen(false);
  };

  const resolveTrackedBlock = (expectedType?: string) => {
    if (!editor) return null;
    const { selection, doc } = editor.state;
    if (
      selection instanceof NodeSelection &&
      (!expectedType || selection.node.type.name === expectedType)
    ) {
      return {
        from: selection.from,
        to: selection.to,
        node: selection.node,
      };
    }

    const pos = selectedNodePosRef.current;
    if (pos === null || pos < 0 || pos >= doc.content.size) return null;
    const node = doc.nodeAt(pos);
    if (!node || (expectedType && node.type.name !== expectedType)) {
      return null;
    }
    return {
      from: pos,
      to: pos + node.nodeSize,
      node,
    };
  };

  const handleUpdateImageAttr = (
    patch: Partial<{ size: ImageSizeOption; align: ImageAlignOption }>
  ) => {
    const resolved = resolveTrackedBlock("image");
    if (!editor || !resolved) return;
    let tr = editor.state.tr.setNodeMarkup(resolved.from, undefined, {
      ...resolved.node.attrs,
      ...patch,
    });
    tr = tr.setSelection(NodeSelection.create(tr.doc, resolved.from));
    editor.view.dispatch(tr);
  };

  const handleSingleFileChosen = (file: File | undefined) => {
    if (!file || !editor) return;
    void uploadSingleImageFile(file).then((uploaded) => {
      if (uploaded && editor) {
        insertBlockWithoutOverwriting(editor, {
          type: "image",
          attrs: {
            src: uploaded.url,
            width: uploaded.width,
            height: uploaded.height,
          },
        });
      }
    });
  };

  const handlePairFilesChosen = async (files: FileList | null) => {
    if (!files || files.length === 0 || !editor) return;
    const arr = Array.from(files);

    if (arr.length >= 2) {
      pendingFirstPairRef.current = null;
      const [imgA, imgB] = await Promise.all([
        uploadSingleImageFile(arr[0]!),
        uploadSingleImageFile(arr[1]!),
      ]);
      if (imgA && imgB) {
        insertBlockWithoutOverwriting(editor, {
          type: "imagePair",
          attrs: {
            srcA: imgA.url,
            widthA: imgA.width,
            heightA: imgA.height,
            srcB: imgB.url,
            widthB: imgB.width,
            heightB: imgB.height,
          },
        });
      }
      return;
    }

    const uploaded = await uploadSingleImageFile(arr[0]!);
    if (!uploaded) return;

    if (pendingFirstPairRef.current) {
      const firstImg = pendingFirstPairRef.current;
      pendingFirstPairRef.current = null;
      insertBlockWithoutOverwriting(editor, {
        type: "imagePair",
        attrs: {
          srcA: firstImg.url,
          widthA: firstImg.width,
          heightA: firstImg.height,
          srcB: uploaded.url,
          widthB: uploaded.width,
          heightB: uploaded.height,
        },
      });
    } else {
      pendingFirstPairRef.current = uploaded;
      pairInputRef.current?.click();
    }
  };

  const handleAddPhotoBesideSelected = async (file: File | undefined) => {
    if (!file || !editor || !pairAnchorRangeRef.current) return;
    const anchor = pairAnchorRangeRef.current;
    pairAnchorRangeRef.current = null;

    const secondImg = await uploadSingleImageFile(file);
    if (!secondImg) return;

    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: anchor.from, to: anchor.to },
        {
          type: "imagePair",
          attrs: {
            srcA: anchor.src,
            altA: anchor.alt,
            widthA: anchor.width,
            heightA: anchor.height,
            pitchSnapshotA: anchor.pitchSnapshot,
            pitchConfigA: anchor.pitchConfig,
            playerSpotA: anchor.playerSpot,
            playerSpotConfigA: anchor.playerSpotConfig,
            srcB: secondImg.url,
            altB: "",
            widthB: secondImg.width,
            heightB: secondImg.height,
            pitchSnapshotB: null,
            pitchConfigB: null,
            playerSpotB: null,
            playerSpotConfigB: null,
          },
        }
      )
      .run();
  };

  const captureCurrentSelectionRange = (): { from: number; to: number } | null => {
    const resolved = resolveTrackedBlock();
    if (resolved) return { from: resolved.from, to: resolved.to };
    if (!editor) return null;
    const { selection } = editor.state;
    return { from: selection.from, to: selection.to };
  };

  const handleTriggerAddPhotoBeside = () => {
    if (!editor || !selectedImageState) return;
    const range = captureCurrentSelectionRange();
    if (!range) return;
    pairAnchorRangeRef.current = {
      from: range.from,
      to: range.to,
      src: selectedImageState.src,
      alt: selectedImageState.alt,
      width: selectedImageState.width,
      height: selectedImageState.height,
      pitchSnapshot: selectedImageState.pitchSnapshot,
      pitchConfig: selectedImageState.pitchConfigRaw,
      playerSpot: selectedImageState.playerSpot,
      playerSpotConfig: selectedImageState.playerSpotConfigRaw,
    };
    addPhotoBesideInputRef.current?.click();
  };

  const handleTriggerAddPitchBeside = () => {
    if (!editor || !selectedImageState) return;
    const range = captureCurrentSelectionRange();
    if (!range) return;
    pairAnchorRangeRef.current = {
      from: range.from,
      to: range.to,
      src: selectedImageState.src,
      alt: selectedImageState.alt,
      width: selectedImageState.width,
      height: selectedImageState.height,
      pitchSnapshot: selectedImageState.pitchSnapshot,
      pitchConfig: selectedImageState.pitchConfigRaw,
      playerSpot: selectedImageState.playerSpot,
      playerSpotConfig: selectedImageState.playerSpotConfigRaw,
    };
    setPitchIntent("pairBesideSingle");
    setEditingPitchConfig(null);
    setPitchModalOpen(true);
  };

  const handleTriggerAddSpotBeside = () => {
    if (!editor || !selectedImageState) return;
    const range = captureCurrentSelectionRange();
    if (!range) return;
    pairAnchorRangeRef.current = {
      from: range.from,
      to: range.to,
      src: selectedImageState.src,
      alt: selectedImageState.alt,
      width: selectedImageState.width,
      height: selectedImageState.height,
      pitchSnapshot: selectedImageState.pitchSnapshot,
      pitchConfig: selectedImageState.pitchConfigRaw,
      playerSpot: selectedImageState.playerSpot,
      playerSpotConfig: selectedImageState.playerSpotConfigRaw,
    };
    setSpotIntent("pairBesideSingle");
    setEditingSpotConfig(null);
    setSpotModalOpen(true);
  };

  const handleMergeWithNextImage = () => {
    const resolved = resolveTrackedBlock("image");
    if (!editor || !resolved) return;
    const { doc } = editor.state;
    const rootIndex = doc.resolve(resolved.from).index(0);
    const nextIndex = findNextMergeableImageRootIndex(doc, rootIndex);
    if (nextIndex === null) return;

    const firstNode = doc.child(rootIndex);
    const secondNode = doc.child(nextIndex);

    let startPos = 0;
    for (let i = 0; i < rootIndex; i += 1) {
      startPos += doc.child(i).nodeSize;
    }
    let endPos = startPos;
    for (let i = rootIndex; i <= nextIndex; i += 1) {
      endPos += doc.child(i).nodeSize;
    }

    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: startPos, to: endPos },
        {
          type: "imagePair",
          attrs: {
            srcA: String(firstNode.attrs.src ?? ""),
            altA: String(firstNode.attrs.alt ?? ""),
            widthA: firstNode.attrs.width ? String(firstNode.attrs.width) : null,
            heightA: firstNode.attrs.height ? String(firstNode.attrs.height) : null,
            pitchSnapshotA:
              firstNode.attrs.pitchSnapshot === "true" ? "true" : null,
            pitchConfigA: firstNode.attrs.pitchConfig
              ? String(firstNode.attrs.pitchConfig)
              : null,
            playerSpotA:
              firstNode.attrs.playerSpot === "true" ? "true" : null,
            playerSpotConfigA: firstNode.attrs.playerSpotConfig
              ? String(firstNode.attrs.playerSpotConfig)
              : null,
            srcB: String(secondNode.attrs.src ?? ""),
            altB: String(secondNode.attrs.alt ?? ""),
            widthB: secondNode.attrs.width ? String(secondNode.attrs.width) : null,
            heightB: secondNode.attrs.height ? String(secondNode.attrs.height) : null,
            pitchSnapshotB:
              secondNode.attrs.pitchSnapshot === "true" ? "true" : null,
            pitchConfigB: secondNode.attrs.pitchConfig
              ? String(secondNode.attrs.pitchConfig)
              : null,
            playerSpotB:
              secondNode.attrs.playerSpot === "true" ? "true" : null,
            playerSpotConfigB: secondNode.attrs.playerSpotConfig
              ? String(secondNode.attrs.playerSpotConfig)
              : null,
          },
        }
      )
      .run();
  };

  const handleSwapPairSides = () => {
    const resolved = resolveTrackedBlock("imagePair");
    if (!editor || !resolved) return;
    const attrs = resolved.node.attrs as {
      srcA?: string;
      altA?: string;
      widthA?: string | number | null;
      heightA?: string | number | null;
      pitchSnapshotA?: string | null;
      pitchConfigA?: string | null;
      playerSpotA?: string | null;
      playerSpotConfigA?: string | null;
      srcB?: string;
      altB?: string;
      widthB?: string | number | null;
      heightB?: string | number | null;
      pitchSnapshotB?: string | null;
      pitchConfigB?: string | null;
      playerSpotB?: string | null;
      playerSpotConfigB?: string | null;
    };
    let tr = editor.state.tr.setNodeMarkup(resolved.from, undefined, {
      srcA: attrs.srcB ?? "",
      altA: attrs.altB ?? "",
      widthA: attrs.widthB ?? null,
      heightA: attrs.heightB ?? null,
      pitchSnapshotA: attrs.pitchSnapshotB ?? null,
      pitchConfigA: attrs.pitchConfigB ?? null,
      playerSpotA: attrs.playerSpotB ?? null,
      playerSpotConfigA: attrs.playerSpotConfigB ?? null,
      srcB: attrs.srcA ?? "",
      altB: attrs.altA ?? "",
      widthB: attrs.widthA ?? null,
      heightB: attrs.heightA ?? null,
      pitchSnapshotB: attrs.pitchSnapshotA ?? null,
      pitchConfigB: attrs.pitchConfigA ?? null,
      playerSpotB: attrs.playerSpotA ?? null,
      playerSpotConfigB: attrs.playerSpotConfigA ?? null,
    });
    tr = tr.setSelection(NodeSelection.create(tr.doc, resolved.from));
    editor.view.dispatch(tr);
  };

  const handleSplitPair = () => {
    const resolved = resolveTrackedBlock("imagePair");
    if (!editor || !resolved || !selectedPairState) return;
    const range = { from: resolved.from, to: resolved.to };

    editor
      .chain()
      .focus()
      .insertContentAt(range, [
        {
          type: "image",
          attrs: {
            src: selectedPairState.srcA,
            alt: selectedPairState.altA,
            width: selectedPairState.widthA,
            height: selectedPairState.heightA,
            pitchSnapshot: selectedPairState.pitchSnapshotA,
            pitchConfig: selectedPairState.pitchConfigRawA,
            playerSpot: selectedPairState.playerSpotA,
            playerSpotConfig: selectedPairState.playerSpotConfigRawA,
          },
        },
        {
          type: "image",
          attrs: {
            src: selectedPairState.srcB,
            alt: selectedPairState.altB,
            width: selectedPairState.widthB,
            height: selectedPairState.heightB,
            pitchSnapshot: selectedPairState.pitchSnapshotB,
            pitchConfig: selectedPairState.pitchConfigRawB,
            playerSpot: selectedPairState.playerSpotB,
            playerSpotConfig: selectedPairState.playerSpotConfigRawB,
          },
        },
      ])
      .run();
  };

  const handleReplaceSideFile = (file: File | undefined) => {
    if (!file || !editor) return;
    const side = replaceSideTargetRef.current;
    const savedPos = selectedNodePosRef.current;
    void uploadSingleImageFile(file).then((uploaded) => {
      if (!uploaded || !editor) return;
      const pos = savedPos ?? selectedNodePosRef.current;
      if (pos === null) return;
      const node = editor.state.doc.nodeAt(pos);
      if (!node || node.type.name !== "imagePair") return;
      let tr = editor.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        ...(side === "first"
          ? {
              srcA: uploaded.url,
              widthA: uploaded.width,
              heightA: uploaded.height,
              pitchSnapshotA: null,
              pitchConfigA: null,
              playerSpotA: null,
              playerSpotConfigA: null,
            }
          : {
              srcB: uploaded.url,
              widthB: uploaded.width,
              heightB: uploaded.height,
              pitchSnapshotB: null,
              pitchConfigB: null,
              playerSpotB: null,
              playerSpotConfigB: null,
            }),
      });
      tr = tr.setSelection(NodeSelection.create(tr.doc, pos));
      editor.view.dispatch(tr);
    });
  };

  const handleTriggerReplaceFirst = () => {
    replaceSideTargetRef.current = "first";
    replaceSideInputRef.current?.click();
  };

  const handleTriggerReplaceSecond = () => {
    replaceSideTargetRef.current = "second";
    replaceSideInputRef.current?.click();
  };

  const handleOpenNewPitchModal = () => {
    pendingFirstPitchRef.current = null;
    setPitchIntent("insertSingle");
    setEditingPitchConfig(null);
    setPitchModalOpen(true);
  };

  const handleOpenNewPitchPairModal = () => {
    pendingFirstPitchRef.current = null;
    setPitchIntent("newPairStep1");
    setEditingPitchConfig(null);
    setPitchModalOpen(true);
  };

  const parsePitchConfigSafe = (
    raw: string | null
  ): StaticPitchSnapshotConfig | null => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StaticPitchSnapshotConfig;
    } catch {
      return null;
    }
  };

  const handleEditSelectedPitch = () => {
    if (!selectedImageState?.pitchConfigRaw) return;
    editTargetRangeRef.current = captureCurrentSelectionRange();
    setPitchIntent("editSingle");
    setEditingPitchConfig(parsePitchConfigSafe(selectedImageState.pitchConfigRaw));
    setPitchModalOpen(true);
  };

  const handleEditPairPitchFirst = () => {
    if (!selectedPairState?.pitchConfigRawA) return;
    editTargetRangeRef.current = captureCurrentSelectionRange();
    setPitchIntent("editPairFirst");
    setEditingPitchConfig(parsePitchConfigSafe(selectedPairState.pitchConfigRawA));
    setPitchModalOpen(true);
  };

  const handleEditPairPitchSecond = () => {
    if (!selectedPairState?.pitchConfigRawB) return;
    editTargetRangeRef.current = captureCurrentSelectionRange();
    setPitchIntent("editPairSecond");
    setEditingPitchConfig(parsePitchConfigSafe(selectedPairState.pitchConfigRawB));
    setPitchModalOpen(true);
  };

  const handlePitchModalOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      // Safety net: if Admin generated Pitch 1 of a pair and closed Step 2, insert Pitch 1 as a single pitch so work is never lost
      if (
        pitchIntent === "newPairStep2" &&
        pendingFirstPitchRef.current &&
        editor
      ) {
        const first = pendingFirstPitchRef.current;
        pendingFirstPitchRef.current = null;
        insertBlockWithoutOverwriting(editor, {
          type: "image",
          attrs: {
            src: first.url,
            alt: first.alt,
            width: first.width,
            height: first.height,
            pitchSnapshot: "true",
            pitchConfig: JSON.stringify(first.config),
          },
        });
      }
      pendingFirstPitchRef.current = null;
      pairAnchorRangeRef.current = null;
      editTargetRangeRef.current = null;
    }
    setPitchModalOpen(nextOpen);
  };

  const handlePitchInserted = (payload: GeneratedPitchPayload) => {
    if (!editor) return;
    const serializedConfig = JSON.stringify(payload.config);

    // 1. Step 1 of 2-Pitches-Side-by-Side -> advance immediately to Step 2 inside the open modal
    if (pitchIntent === "newPairStep1") {
      pendingFirstPitchRef.current = payload;
      setEditingPitchConfig(null);
      setPitchIntent("newPairStep2");
      return;
    }

    // 2. Step 2 of 2-Pitches-Side-by-Side -> insert both pitches side-by-side!
    if (pitchIntent === "newPairStep2" && pendingFirstPitchRef.current) {
      const first = pendingFirstPitchRef.current;
      pendingFirstPitchRef.current = null;
      insertBlockWithoutOverwriting(editor, {
        type: "imagePair",
        attrs: {
          srcA: first.url,
          altA: first.alt,
          widthA: first.width,
          heightA: first.height,
          pitchSnapshotA: "true",
          pitchConfigA: JSON.stringify(first.config),
          srcB: payload.url,
          altB: payload.alt,
          widthB: payload.width,
          heightB: payload.height,
          pitchSnapshotB: "true",
          pitchConfigB: serializedConfig,
        },
      });
      toastSuccess(
        "pitch-snapshot-inserted",
        dict.admin.pitchModal.insertedToast
      );
      return;
    }

    // 3. Pair new pitch side-by-side next to a currently selected single pitch/photo
    if (pitchIntent === "pairBesideSingle" && pairAnchorRangeRef.current) {
      const anchor = pairAnchorRangeRef.current;
      pairAnchorRangeRef.current = null;
      editor
        .chain()
        .focus()
        .insertContentAt(
          { from: anchor.from, to: anchor.to },
          {
            type: "imagePair",
            attrs: {
              srcA: anchor.src,
              altA: anchor.alt,
              widthA: anchor.width,
              heightA: anchor.height,
              pitchSnapshotA: anchor.pitchSnapshot,
              pitchConfigA: anchor.pitchConfig,
              playerSpotA: anchor.playerSpot,
              playerSpotConfigA: anchor.playerSpotConfig,
              srcB: payload.url,
              altB: payload.alt,
              widthB: payload.width,
              heightB: payload.height,
              pitchSnapshotB: "true",
              pitchConfigB: serializedConfig,
            },
          }
        )
        .run();
      toastSuccess(
        "pitch-snapshot-inserted",
        dict.admin.pitchModal.insertedToast
      );
      return;
    }

    // 4. Edit existing single pitch in-place
    if (pitchIntent === "editSingle") {
      const targetRange = editTargetRangeRef.current;
      editTargetRangeRef.current = null;
      if (targetRange) {
        const tr = editor.state.tr.setSelection(
          NodeSelection.create(editor.state.doc, targetRange.from)
        );
        editor.view.dispatch(tr);
      }
      editor
        .chain()
        .focus()
        .updateAttributes("image", {
          src: payload.url,
          alt: payload.alt,
          width: payload.width,
          height: payload.height,
          pitchSnapshot: "true",
          pitchConfig: serializedConfig,
        })
        .run();
      toastSuccess(
        "pitch-snapshot-inserted",
        dict.admin.pitchModal.insertedToast
      );
      return;
    }

    // 5. Edit Side A or Side B of an existing side-by-side pitch pair
    if (pitchIntent === "editPairFirst" || pitchIntent === "editPairSecond") {
      const pairNodeName = "imagePair";
      const targetRange = editTargetRangeRef.current;
      editTargetRangeRef.current = null;
      if (targetRange) {
        const tr = editor.state.tr.setSelection(
          NodeSelection.create(editor.state.doc, targetRange.from)
        );
        editor.view.dispatch(tr);
      }
      editor
        .chain()
        .focus()
        .updateAttributes(
          pairNodeName,
          pitchIntent === "editPairFirst"
            ? {
                srcA: payload.url,
                altA: payload.alt,
                widthA: payload.width,
                heightA: payload.height,
                pitchSnapshotA: "true",
                pitchConfigA: serializedConfig,
              }
            : {
                srcB: payload.url,
                altB: payload.alt,
                widthB: payload.width,
                heightB: payload.height,
                pitchSnapshotB: "true",
                pitchConfigB: serializedConfig,
              }
        )
        .run();
      toastSuccess(
        "pitch-snapshot-inserted",
        dict.admin.pitchModal.insertedToast
      );
      return;
    }

    // 6. Default (`insertSingle`): NEVER overwrite an existing selected pitch — always insert cleanly with trailing paragraph!
    insertBlockWithoutOverwriting(editor, {
      type: "image",
      attrs: {
        src: payload.url,
        alt: payload.alt,
        width: payload.width,
        height: payload.height,
        pitchSnapshot: "true",
        pitchConfig: serializedConfig,
      },
    });
    toastSuccess(
      "pitch-snapshot-inserted",
      dict.admin.pitchModal.insertedToast
    );
  };

  const parseSpotConfigSafe = (
    raw: string | null
  ): PlayerSpotlightCardConfig | null => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PlayerSpotlightCardConfig;
    } catch {
      return null;
    }
  };

  const handleOpenNewSpotModal = () => {
    pendingFirstSpotRef.current = null;
    setSpotIntent("insertSingle");
    setEditingSpotConfig(null);
    setSpotModalOpen(true);
  };

  const handleOpenNewSpotPairModal = () => {
    pendingFirstSpotRef.current = null;
    setSpotIntent("newPairStep1");
    setEditingSpotConfig(null);
    setSpotModalOpen(true);
  };

  const handleEditSelectedSpot = () => {
    if (!selectedImageState?.playerSpotConfigRaw) return;
    editTargetRangeRef.current = captureCurrentSelectionRange();
    setSpotIntent("editSingle");
    setEditingSpotConfig(
      parseSpotConfigSafe(selectedImageState.playerSpotConfigRaw)
    );
    setSpotModalOpen(true);
  };

  const handleEditPairSpotFirst = () => {
    if (!selectedPairState?.playerSpotConfigRawA) return;
    editTargetRangeRef.current = captureCurrentSelectionRange();
    setSpotIntent("editPairFirst");
    setEditingSpotConfig(
      parseSpotConfigSafe(selectedPairState.playerSpotConfigRawA)
    );
    setSpotModalOpen(true);
  };

  const handleEditPairSpotSecond = () => {
    if (!selectedPairState?.playerSpotConfigRawB) return;
    editTargetRangeRef.current = captureCurrentSelectionRange();
    setSpotIntent("editPairSecond");
    setEditingSpotConfig(
      parseSpotConfigSafe(selectedPairState.playerSpotConfigRawB)
    );
    setSpotModalOpen(true);
  };

  const handleSpotModalOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (
        spotIntent === "newPairStep2" &&
        pendingFirstSpotRef.current &&
        editor
      ) {
        const first = pendingFirstSpotRef.current;
        pendingFirstSpotRef.current = null;
        insertBlockWithoutOverwriting(editor, {
          type: "image",
          attrs: {
            src: first.url,
            alt: first.alt,
            width: first.width,
            height: first.height,
            size: "md",
            align: "center",
            playerSpot: "true",
            playerSpotConfig: JSON.stringify(first.config),
          },
        });
      }
      pendingFirstSpotRef.current = null;
      pairAnchorRangeRef.current = null;
      editTargetRangeRef.current = null;
    }
    setSpotModalOpen(nextOpen);
  };

  const handleSpotInserted = (payload: GeneratedSpotPayload) => {
    if (!editor) return;
    const serializedConfig = JSON.stringify(payload.config);

    if (spotIntent === "newPairStep1") {
      pendingFirstSpotRef.current = payload;
      setEditingSpotConfig(null);
      setSpotIntent("newPairStep2");
      return;
    }

    if (spotIntent === "newPairStep2" && pendingFirstSpotRef.current) {
      const first = pendingFirstSpotRef.current;
      pendingFirstSpotRef.current = null;
      insertBlockWithoutOverwriting(editor, {
        type: "imagePair",
        attrs: {
          srcA: first.url,
          altA: first.alt,
          widthA: first.width,
          heightA: first.height,
          playerSpotA: "true",
          playerSpotConfigA: JSON.stringify(first.config),
          srcB: payload.url,
          altB: payload.alt,
          widthB: payload.width,
          heightB: payload.height,
          playerSpotB: "true",
          playerSpotConfigB: serializedConfig,
        },
      });
      toastSuccess(
        "player-spot-inserted",
        dict.admin.playerSpotModal.insertedToast
      );
      return;
    }

    if (spotIntent === "pairBesideSingle" && pairAnchorRangeRef.current) {
      const anchor = pairAnchorRangeRef.current;
      pairAnchorRangeRef.current = null;
      editor
        .chain()
        .focus()
        .insertContentAt(
          { from: anchor.from, to: anchor.to },
          {
            type: "imagePair",
            attrs: {
              srcA: anchor.src,
              altA: anchor.alt,
              widthA: anchor.width,
              heightA: anchor.height,
              pitchSnapshotA: anchor.pitchSnapshot,
              pitchConfigA: anchor.pitchConfig,
              playerSpotA: anchor.playerSpot,
              playerSpotConfigA: anchor.playerSpotConfig,
              srcB: payload.url,
              altB: payload.alt,
              widthB: payload.width,
              heightB: payload.height,
              playerSpotB: "true",
              playerSpotConfigB: serializedConfig,
            },
          }
        )
        .run();
      toastSuccess(
        "player-spot-inserted",
        dict.admin.playerSpotModal.insertedToast
      );
      return;
    }

    if (spotIntent === "editSingle") {
      const targetRange = editTargetRangeRef.current;
      editTargetRangeRef.current = null;
      const pos = targetRange?.from ?? selectedNodePosRef.current;
      if (pos !== null && pos !== undefined) {
        const existingNode = editor.state.doc.nodeAt(pos);
        if (existingNode && existingNode.type.name === "image") {
          let tr = editor.state.tr.setNodeMarkup(pos, undefined, {
            ...existingNode.attrs,
            src: payload.url,
            alt: payload.alt,
            width: payload.width,
            height: payload.height,
            playerSpot: "true",
            playerSpotConfig: serializedConfig,
          });
          tr = tr.setSelection(NodeSelection.create(tr.doc, pos));
          editor.view.dispatch(tr);
          toastSuccess(
            "player-spot-inserted",
            dict.admin.playerSpotModal.insertedToast
          );
          return;
        }
      }
    }

    if (spotIntent === "editPairFirst" || spotIntent === "editPairSecond") {
      const targetRange = editTargetRangeRef.current;
      editTargetRangeRef.current = null;
      const pos = targetRange?.from ?? selectedNodePosRef.current;
      if (pos !== null && pos !== undefined) {
        const existingNode = editor.state.doc.nodeAt(pos);
        if (existingNode && existingNode.type.name === "imagePair") {
          let tr = editor.state.tr.setNodeMarkup(pos, undefined, {
            ...existingNode.attrs,
            ...(spotIntent === "editPairFirst"
              ? {
                  srcA: payload.url,
                  altA: payload.alt,
                  widthA: payload.width,
                  heightA: payload.height,
                  playerSpotA: "true",
                  playerSpotConfigA: serializedConfig,
                }
              : {
                  srcB: payload.url,
                  altB: payload.alt,
                  widthB: payload.width,
                  heightB: payload.height,
                  playerSpotB: "true",
                  playerSpotConfigB: serializedConfig,
                }),
          });
          tr = tr.setSelection(NodeSelection.create(tr.doc, pos));
          editor.view.dispatch(tr);
          toastSuccess(
            "player-spot-inserted",
            dict.admin.playerSpotModal.insertedToast
          );
          return;
        }
      }
    }

    insertBlockWithoutOverwriting(editor, {
      type: "image",
      attrs: {
        src: payload.url,
        alt: payload.alt,
        width: payload.width,
        height: payload.height,
        size: "md",
        align: "center",
        playerSpot: "true",
        playerSpotConfig: serializedConfig,
      },
    });
    toastSuccess(
      "player-spot-inserted",
      dict.admin.playerSpotModal.insertedToast
    );
  };

  const ToolbarBtn = ({
    active,
    onClick,
    title,
    children,
    disabled,
  }: {
    active?: boolean;
    onClick: () => void;
    title: string;
    children: React.ReactNode;
    disabled?: boolean;
  }) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-700 transition-colors focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40",
        active
          ? "bg-navy text-pitch shadow-xs"
          : "hover:bg-slate-200/80 hover:text-navy"
      )}
    >
      {children}
    </button>
  );

  const isBulletActive = Boolean(editor?.isActive("bulletList"));
  const isOrderedActive = Boolean(editor?.isActive("orderedList"));
  const activePairStep: 1 | 2 | null =
    pitchIntent === "newPairStep1"
      ? 1
      : pitchIntent === "newPairStep2"
        ? 2
        : null;
  const activeSpotPairStep: 1 | 2 | null =
    spotIntent === "newPairStep1"
      ? 1
      : spotIntent === "newPairStep2"
        ? 2
        : null;

  const handleToggleBulletList = () => {
    editor?.chain().focus().toggleBulletList().run();
  };
  const handleToggleOrderedList = () => {
    editor?.chain().focus().toggleOrderedList().run();
  };
  const handleDeleteSelection = () => {
    if (!editor) return;
    const resolved = resolveTrackedBlock();
    if (resolved) {
      const tr = editor.state.tr.delete(resolved.from, resolved.to);
      editor.view.dispatch(tr);
      selectedNodePosRef.current = null;
      setSelectedImageState(null);
      setSelectedPairState(null);
      setSelectedPlayerCardId(null);
      return;
    }
    editor.chain().focus().deleteSelection().run();
  };
  const handleMoveUp = () => {
    if (!editor) return;
    const resolved = resolveTrackedBlock();
    if (resolved && !(editor.state.selection instanceof NodeSelection)) {
      editor.view.dispatch(
        editor.state.tr.setSelection(
          NodeSelection.create(editor.state.doc, resolved.from)
        )
      );
    }
    moveSelectedRootBlock(editor, "up");
  };
  const handleMoveDown = () => {
    if (!editor) return;
    const resolved = resolveTrackedBlock();
    if (resolved && !(editor.state.selection instanceof NodeSelection)) {
      editor.view.dispatch(
        editor.state.tr.setSelection(
          NodeSelection.create(editor.state.doc, resolved.from)
        )
      );
    }
    moveSelectedRootBlock(editor, "down");
  };

  const sizeOptions: ReadonlyArray<{ key: ImageSizeOption; label: string }> = [
    { key: "sm", label: tb.imgSizeSm },
    { key: "md", label: tb.imgSizeMd },
    { key: "full", label: tb.imgSizeFull },
  ];
  const alignOptions: ReadonlyArray<{ key: ImageAlignOption; label: string }> = [
    { key: "start", label: tb.imgAlignStart },
    { key: "center", label: tb.imgAlignCenter },
    { key: "end", label: tb.imgAlignEnd },
  ];

  return (
    <div className="editor-shell relative">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.currentTarget.value = "";
          handleSingleFileChosen(file);
        }}
      />
      <input
        ref={pairInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          void handlePairFilesChosen(files);
          e.currentTarget.value = "";
        }}
      />
      <input
        ref={addPhotoBesideInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.currentTarget.value = "";
          void handleAddPhotoBesideSelected(file);
        }}
      />
      <input
        ref={replaceSideInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.currentTarget.value = "";
          handleReplaceSideFile(file);
        }}
      />

      {/* Zero-Scroll Stacked Editor Toolbar (100% of icons & labels visible on Mobile & Desktop) */}
      <div className="editor-toolbar-bar relative">
        {/* Text Formatting Rows (2 balanced rows on Mobile, 1 row on Desktop — ZERO horizontal scroll) */}
        <div className="grid gap-1.5 border-b border-slate-200/80 px-2 py-2 md:flex md:flex-wrap md:items-center">
          {/* Sub-Row 1 on Mobile: Text Style + Headings + Undo/Redo */}
          <div className="flex items-center justify-between gap-1.5 md:contents">
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
              <ToolbarBtn
                title={tb.bold}
                active={editor?.isActive("bold")}
                onClick={() => editor?.chain().focus().toggleBold().run()}
              >
                <Bold aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.italic}
                active={editor?.isActive("italic")}
                onClick={() => editor?.chain().focus().toggleItalic().run()}
              >
                <Italic aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.underline}
                active={editor?.isActive("underline")}
                onClick={() => editor?.chain().focus().toggleUnderline().run()}
              >
                <UnderlineIcon aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <div
                aria-hidden="true"
                className="mx-0.5 h-4 w-px bg-slate-200"
              />

              <ToolbarBtn
                title={tb.h2}
                active={editor?.isActive("heading", { level: 2 })}
                onClick={() =>
                  editor?.chain().focus().toggleHeading({ level: 2 }).run()
                }
              >
                <Heading2 aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.h3}
                active={editor?.isActive("heading", { level: 3 })}
                onClick={() =>
                  editor?.chain().focus().toggleHeading({ level: 3 }).run()
                }
              >
                <Heading3 aria-hidden="true" className="size-4" />
              </ToolbarBtn>
            </div>

            <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5 md:order-last md:ms-auto">
              <ToolbarBtn
                title={tb.undo}
                disabled={!editor?.can().undo()}
                onClick={() => editor?.chain().focus().undo().run()}
              >
                <Undo2 aria-hidden="true" className="size-4" />
              </ToolbarBtn>
              <ToolbarBtn
                title={tb.redo}
                disabled={!editor?.can().redo()}
                onClick={() => editor?.chain().focus().redo().run()}
              >
                <Redo2 aria-hidden="true" className="size-4" />
              </ToolbarBtn>
            </div>
          </div>

          {/* Sub-Row 2 on Mobile: Lists & Quotes + Align & Link & Emoji */}
          <div className="flex items-center justify-between gap-1.5 md:contents">
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
              <ToolbarBtn
                title={tb.bulletList}
                active={isBulletActive}
                onClick={handleToggleBulletList}
              >
                <List aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.orderedList}
                active={isOrderedActive}
                onClick={handleToggleOrderedList}
              >
                <ListOrdered aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.quote}
                active={editor?.isActive("blockquote")}
                onClick={() => editor?.chain().focus().toggleBlockquote().run()}
              >
                <Quote aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.divider}
                onClick={() => editor?.chain().focus().setHorizontalRule().run()}
              >
                <Minus aria-hidden="true" className="size-4" />
              </ToolbarBtn>
            </div>

            <div className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
              <ToolbarBtn
                title={tb.alignStart}
                active={editor?.isActive({ textAlign: "start" })}
                onClick={() =>
                  editor?.chain().focus().setTextAlign("start").run()
                }
              >
                <AlignLeft aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.alignCenter}
                active={editor?.isActive({ textAlign: "center" })}
                onClick={() =>
                  editor?.chain().focus().setTextAlign("center").run()
                }
              >
                <AlignCenter aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.link}
                active={editor?.isActive("link")}
                onClick={handleSetLink}
              >
                <Link2 aria-hidden="true" className="size-4" />
              </ToolbarBtn>

              <ToolbarBtn
                title={tb.emoji}
                active={emojiOpen}
                onClick={() => setEmojiOpen((prev) => !prev)}
              >
                <SmilePlus aria-hidden="true" className="size-4" />
              </ToolbarBtn>
            </div>
          </div>
        </div>

        {/* Floating Emoji Tray */}
        {emojiOpen ? (
          <div className="absolute end-2 top-20 z-30 w-64 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl md:start-2 md:end-auto md:top-12">
            <div className="grid grid-cols-8 gap-1">
              {QUICK_FPL_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertEmoji(em)}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-base transition-transform hover:scale-125 hover:bg-slate-100"
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Media & FPL Blocks: Spacious 2-Column Grid on Mobile (Zero Truncated Text!), Single Bar on Desktop */}
        <div className="grid grid-cols-2 gap-1.5 p-2 lg:flex lg:flex-wrap lg:items-center">
          {/* 1. Single & Pair FPL Pitch */}
          <button
            type="button"
            onClick={handleOpenNewPitchModal}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-3 text-xs font-extrabold text-pitch shadow-xs transition-colors hover:bg-navy-light"
          >
            <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{tb.insertPitch}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenNewPitchPairModal}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-pitch-strong/35 bg-pitch-soft px-3 text-xs font-extrabold text-pitch-strong transition-colors hover:bg-pitch/20"
          >
            <Columns2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{tb.insertPitchPair}</span>
          </button>

          {/* 2. Single & Pair DoctorFPL Spotlight Player Cards */}
          <button
            type="button"
            onClick={handleOpenNewSpotModal}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-action/35 bg-sky-soft/75 px-3 text-xs font-extrabold text-action transition-colors hover:bg-sky-soft"
          >
            <UserPlus aria-hidden="true" className="size-3.5 shrink-0" />
            <span>{tb.insertPlayerCard}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenNewSpotPairModal}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-action/30 bg-white px-3 text-xs font-extrabold text-navy transition-colors hover:bg-sky-soft/45"
          >
            <Users
              aria-hidden="true"
              className="size-3.5 shrink-0 text-action"
            />
            <span>{tb.insertPlayerPair}</span>
          </button>

          {/* 3. Single & Pair Photos */}
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100 disabled:opacity-50"
          >
            {isUploading ? (
              <Spinner className="size-3.5 shrink-0" />
            ) : (
              <ImagePlus
                aria-hidden="true"
                className="size-3.5 shrink-0 text-action"
              />
            )}
            <span>{isUploading ? copy.uploadingImage : tb.insertImage}</span>
          </button>

          <button
            type="button"
            disabled={isUploading}
            onClick={() => {
              pendingFirstPairRef.current = null;
              pairInputRef.current?.click();
            }}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-navy transition-colors hover:bg-slate-100 disabled:opacity-50"
          >
            <Columns2
              aria-hidden="true"
              className="size-3.5 shrink-0 text-pitch-strong"
            />
            <span>{tb.insertImagePair}</span>
          </button>
        </div>
      </div>

      {/* Sticky Contextual Bar when a Single Image or Single Pitch is Selected (Works on Mobile & Desktop!) */}
      {selectedImageState && editor ? (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="sticky top-14 z-20 flex flex-wrap items-center gap-1.5 border-b border-action/25 bg-sky-soft/95 px-2.5 py-2 shadow-sm backdrop-blur-xs"
        >
          <span className="text-micro font-extrabold text-navy">
            {tb.selectedImageLabel}
          </span>

          {/* Size Segmented Control (Small / Medium / Full) */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
            {sizeOptions.map((opt) => {
              const isSizeActive = selectedImageState.size === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleUpdateImageAttr({ size: opt.key })}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 text-chip-gw font-extrabold transition-colors",
                    isSizeActive
                      ? "bg-navy text-pitch"
                      : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Logical Alignment Segmented Control (Right / Center / Left) */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
            {alignOptions.map((opt) => {
              const isAlignActive = selectedImageState.align === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleUpdateImageAttr({ align: opt.key })}
                  className={cn(
                    "cursor-pointer rounded-md px-2.5 py-1 text-chip-gw font-extrabold transition-colors",
                    isAlignActive
                      ? "bg-navy text-pitch"
                      : "text-slate-700 hover:bg-slate-100"
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Move Up / Move Down */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              title={tb.imgMoveUp}
              aria-label={tb.imgMoveUp}
              onClick={handleMoveUp}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              title={tb.imgMoveDown}
              aria-label={tb.imgMoveDown}
              onClick={handleMoveDown}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>

          {selectedImageState.pitchConfigRaw ? (
            <button
              type="button"
              onClick={handleEditSelectedPitch}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editSelectedPitch}</span>
            </button>
          ) : null}

          {selectedImageState.playerSpotConfigRaw ? (
            <button
              type="button"
              onClick={handleEditSelectedSpot}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-action/35 bg-white px-2.5 text-micro font-extrabold text-action"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editSelectedPlayerSpot}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleTriggerAddSpotBeside}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-action/30 bg-white px-2.5 text-micro font-extrabold text-action hover:bg-sky-soft"
          >
            <UserPlus aria-hidden="true" className="size-3" />
            <span>{tb.addPlayerSpotBeside}</span>
          </button>

          <button
            type="button"
            onClick={handleTriggerAddPitchBeside}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg bg-navy px-2.5 text-micro font-extrabold text-pitch hover:bg-navy-light"
          >
            <LayoutGrid aria-hidden="true" className="size-3" />
            <span>{tb.addPitchBeside}</span>
          </button>

          <button
            type="button"
            onClick={handleTriggerAddPhotoBeside}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-extrabold text-navy hover:bg-slate-100"
          >
            <Columns2 aria-hidden="true" className="size-3 text-action" />
            <span>{tb.addPhotoBeside}</span>
          </button>

          {selectedImageState.canMergeWithNext ? (
            <button
              type="button"
              onClick={handleMergeWithNextImage}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-action/30 bg-white px-2.5 text-micro font-extrabold text-action hover:bg-sky-soft/60"
            >
              <Columns2 aria-hidden="true" className="size-3" />
              <span>{tb.mergeWithNext}</span>
            </button>
          ) : null}

          {/* Prominent 1-Tap Delete Image Button */}
          <button
            type="button"
            onClick={handleDeleteSelection}
            className="ms-auto inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-danger/30 bg-danger/10 px-2.5 text-chip-gw font-extrabold text-danger transition-colors hover:bg-danger hover:text-white"
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            <span>{tb.imgRemove}</span>
          </button>
        </div>
      ) : null}

      {/* Sticky Contextual Bar when a Side-by-Side Pair is Selected */}
      {selectedPairState && editor ? (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="sticky top-14 z-20 flex flex-wrap items-center gap-1.5 border-b border-action/25 bg-sky-soft/95 px-2.5 py-2 shadow-sm backdrop-blur-xs"
        >
          <span className="text-micro font-extrabold text-navy">
            {tb.selectedPairLabel}
          </span>

          <button
            type="button"
            onClick={handleSwapPairSides}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-extrabold text-navy hover:bg-slate-100"
          >
            <ArrowLeftRight aria-hidden="true" className="size-3.5 text-action" />
            <span>{tb.pairSwap}</span>
          </button>

          <button
            type="button"
            onClick={handleSplitPair}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-extrabold text-navy hover:bg-slate-100"
          >
            <Rows2 aria-hidden="true" className="size-3.5 text-pitch-strong" />
            <span>{tb.splitPair}</span>
          </button>

          {selectedPairState.pitchConfigRawA ? (
            <button
              type="button"
              onClick={handleEditPairPitchFirst}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editFirstPitch}</span>
            </button>
          ) : null}

          {selectedPairState.pitchConfigRawB ? (
            <button
              type="button"
              onClick={handleEditPairPitchSecond}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editSecondPitch}</span>
            </button>
          ) : null}

          {selectedPairState.playerSpotConfigRawA ? (
            <button
              type="button"
              onClick={handleEditPairSpotFirst}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-action/35 bg-white px-2.5 text-micro font-extrabold text-action"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editFirstPlayerSpot}</span>
            </button>
          ) : null}

          {selectedPairState.playerSpotConfigRawB ? (
            <button
              type="button"
              onClick={handleEditPairSpotSecond}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-action/35 bg-white px-2.5 text-micro font-extrabold text-action"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editSecondPlayerSpot}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleTriggerReplaceFirst}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-bold text-slate-700 hover:bg-slate-100"
          >
            <span>{tb.pairReplaceFirst}</span>
          </button>

          <button
            type="button"
            onClick={handleTriggerReplaceSecond}
            className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-bold text-slate-700 hover:bg-slate-100"
          >
            <span>{tb.pairReplaceSecond}</span>
          </button>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              title={tb.imgMoveUp}
              aria-label={tb.imgMoveUp}
              onClick={handleMoveUp}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              title={tb.imgMoveDown}
              aria-label={tb.imgMoveDown}
              onClick={handleMoveDown}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleDeleteSelection}
            className="ms-auto inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-danger/30 bg-danger/10 px-2.5 text-chip-gw font-extrabold text-danger transition-colors hover:bg-danger hover:text-white"
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            <span>{tb.imgRemove}</span>
          </button>
        </div>
      ) : null}

      {/* Sticky Contextual Bar when an Inline FPL Player Card is Selected */}
      {selectedPlayerCardId && editor ? (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="sticky top-14 z-20 flex items-center gap-2 border-b border-action/25 bg-sky-soft/95 px-2.5 py-2 shadow-sm backdrop-blur-xs"
        >
          <span className="text-micro font-extrabold text-navy">
            {tb.selectedPlayerLabel}
          </span>
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              title={tb.imgMoveUp}
              aria-label={tb.imgMoveUp}
              onClick={handleMoveUp}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              title={tb.imgMoveDown}
              aria-label={tb.imgMoveDown}
              onClick={handleMoveDown}
              className="inline-flex size-7.5 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={handleDeleteSelection}
            className="ms-auto inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-danger/30 bg-danger/10 px-2.5 text-chip-gw font-extrabold text-danger transition-colors hover:bg-danger hover:text-white"
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            <span>{tb.imgRemove}</span>
          </button>
        </div>
      ) : null}

      {/* Editor Writing Canvas */}
      <div className="editor-canvas-area">
        <EditorContent editor={editor} />
      </div>

      {/* DoctorFPL Spotlight Player Card Builder Modal */}
      <PlayerSpotlightModal
        open={spotModalOpen}
        onOpenChange={handleSpotModalOpenChange}
        locale={locale}
        players={players}
        initialConfig={editingSpotConfig}
        pairStep={activeSpotPairStep}
        onInsert={handleSpotInserted}
      />

      {/* Static DoctorFPL Pitch Builder Modal */}
      <StaticPitchImageModal
        open={pitchModalOpen}
        onOpenChange={handlePitchModalOpenChange}
        locale={locale}
        defaultGameweekId={defaultGameweekId}
        players={players}
        initialConfig={editingPitchConfig}
        pairStep={activePairStep}
        onInsert={handlePitchInserted}
      />
    </div>
  );
}
