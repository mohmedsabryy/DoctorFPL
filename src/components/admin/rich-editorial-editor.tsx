"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Search,
  SmilePlus,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  UserPlus,
} from "lucide-react";
import { StaticPitchImageModal } from "@/components/admin/static-pitch-image-modal";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { StaticPitchSnapshotConfig } from "@/lib/content-types";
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

type SelectedSingleImageState = {
  src: string;
  alt: string;
  size: ImageSizeOption;
  align: ImageAlignOption;
  pitchSnapshot: string | null;
  pitchConfigRaw: string | null;
  canMergeWithNext: boolean;
};

type SelectedPairState = {
  srcA: string;
  altA: string;
  pitchSnapshotA: string | null;
  pitchConfigRawA: string | null;
  srcB: string;
  altB: string;
  pitchSnapshotB: string | null;
  pitchConfigRawB: string | null;
};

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
    };
  },
});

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
      pitchSnapshotA: { default: null },
      pitchConfigA: { default: null },
      srcB: { default: "" },
      altB: { default: "" },
      pitchSnapshotB: { default: null },
      pitchConfigB: { default: null },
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
            pitchSnapshotA: imgs[0]?.getAttribute("data-pitch-snapshot"),
            pitchConfigA: imgs[0]?.getAttribute("data-pitch-config"),
            srcB: imgs[1]?.getAttribute("src") ?? "",
            altB: imgs[1]?.getAttribute("alt") ?? "",
            pitchSnapshotB: imgs[1]?.getAttribute("data-pitch-snapshot"),
            pitchConfigB: imgs[1]?.getAttribute("data-pitch-config"),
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
    if (node.attrs.pitchSnapshotA === "true") {
      attrsA["data-pitch-snapshot"] = "true";
    }
    if (node.attrs.pitchConfigA) {
      attrsA["data-pitch-config"] = String(node.attrs.pitchConfigA);
    }

    const attrsB: Record<string, string> = {
      src: String(node.attrs.srcB ?? ""),
      alt: String(node.attrs.altB ?? ""),
    };
    if (node.attrs.pitchSnapshotB === "true") {
      attrsB["data-pitch-snapshot"] = "true";
    }
    if (node.attrs.pitchConfigB) {
      attrsB["data-pitch-config"] = String(node.attrs.pitchConfigB);
    }

    return ["div", { "data-image-pair": "true" }, ["img", attrsA], ["img", attrsB]];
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
            size={40}
            className="size-10 shrink-0 rounded-xl border border-slate-200 bg-white object-cover"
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
  const pendingFirstPairUrlRef = useRef<string | null>(null);
  const pendingFirstPitchRef = useRef<GeneratedPitchPayload | null>(null);
  const pairAnchorRangeRef = useRef<{
    from: number;
    to: number;
    src: string;
    alt: string;
    pitchSnapshot: string | null;
    pitchConfig: string | null;
  } | null>(null);
  const editTargetRangeRef = useRef<{ from: number; to: number } | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [playerPickerOpen, setPlayerPickerOpen] = useState(false);
  const [playerPickerQuery, setPlayerPickerQuery] = useState("");
  const [pitchModalOpen, setPitchModalOpen] = useState(false);
  const [pitchIntent, setPitchIntent] =
    useState<PitchModalIntent>("insertSingle");
  const [editingPitchConfig, setEditingPitchConfig] =
    useState<StaticPitchSnapshotConfig | null>(null);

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
    async (file: File): Promise<string | null> => {
      setIsUploading(true);
      try {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", "editorial");

        const res = await fetch("/api/admin/upload", {
          method: "POST",
          body: formData,
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          media?: { url: string };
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

        return json.media.url;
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
          size?: string;
          align?: string;
          pitchSnapshot?: string | null;
          pitchConfig?: string | null;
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
          size: sz,
          align: al,
          pitchSnapshot: attrs.pitchSnapshot === "true" ? "true" : null,
          pitchConfigRaw:
            attrs.pitchSnapshot === "true" && attrs.pitchConfig
              ? attrs.pitchConfig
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
          pitchSnapshotA?: string | null;
          pitchConfigA?: string | null;
          srcB?: string;
          altB?: string;
          pitchSnapshotB?: string | null;
          pitchConfigB?: string | null;
        };
        setSelectedImageState(null);
        setSelectedPlayerCardId(null);
        setSelectedPairState({
          srcA: attrs.srcA ?? "",
          altA: attrs.altA ?? "",
          pitchSnapshotA: attrs.pitchSnapshotA === "true" ? "true" : null,
          pitchConfigRawA:
            attrs.pitchSnapshotA === "true" && attrs.pitchConfigA
              ? attrs.pitchConfigA
              : null,
          srcB: attrs.srcB ?? "",
          altB: attrs.altB ?? "",
          pitchSnapshotB: attrs.pitchSnapshotB === "true" ? "true" : null,
          pitchConfigRawB:
            attrs.pitchSnapshotB === "true" && attrs.pitchConfigB
              ? attrs.pitchConfigB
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
          if (target.closest('[data-player-card-editor="true"]')) return false;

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
                void uploadSingleImageFile(file).then((url) => {
                  if (url && editor) {
                    insertBlockWithoutOverwriting(editor, {
                      type: "image",
                      attrs: { src: url },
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
          ]).then(([urlA, urlB]) => {
            if (urlA && urlB && editor) {
              insertBlockWithoutOverwriting(editor, {
                type: "imagePair",
                attrs: { srcA: urlA, srcB: urlB },
              });
            }
          });
          return true;
        }

        void uploadSingleImageFile(imageFiles[0]!).then((url) => {
          if (url && editor) {
            insertBlockWithoutOverwriting(editor, {
              type: "image",
              attrs: { src: url },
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

  const handleInsertPlayerCard = (playerId: number) => {
    if (!editor) return;
    insertBlockWithoutOverwriting(editor, {
      type: "playerCard",
      attrs: { playerId },
    });
    setPlayerPickerOpen(false);
    setPlayerPickerQuery("");
  };

  const handleSingleFileChosen = (file: File | undefined) => {
    if (!file || !editor) return;
    void uploadSingleImageFile(file).then((url) => {
      if (url && editor) {
        insertBlockWithoutOverwriting(editor, {
          type: "image",
          attrs: { src: url },
        });
      }
    });
  };

  const handlePairFilesChosen = async (files: FileList | null) => {
    if (!files || files.length === 0 || !editor) return;
    const arr = Array.from(files);

    if (arr.length >= 2) {
      pendingFirstPairUrlRef.current = null;
      const [urlA, urlB] = await Promise.all([
        uploadSingleImageFile(arr[0]!),
        uploadSingleImageFile(arr[1]!),
      ]);
      if (urlA && urlB) {
        insertBlockWithoutOverwriting(editor, {
          type: "imagePair",
          attrs: { srcA: urlA, srcB: urlB },
        });
      }
      return;
    }

    const uploaded = await uploadSingleImageFile(arr[0]!);
    if (!uploaded) return;

    if (pendingFirstPairUrlRef.current) {
      const firstUrl = pendingFirstPairUrlRef.current;
      pendingFirstPairUrlRef.current = null;
      insertBlockWithoutOverwriting(editor, {
        type: "imagePair",
        attrs: { srcA: firstUrl, srcB: uploaded },
      });
    } else {
      pendingFirstPairUrlRef.current = uploaded;
      pairInputRef.current?.click();
    }
  };

  const handleAddPhotoBesideSelected = async (file: File | undefined) => {
    if (!file || !editor || !pairAnchorRangeRef.current) return;
    const anchor = pairAnchorRangeRef.current;
    pairAnchorRangeRef.current = null;

    const secondUrl = await uploadSingleImageFile(file);
    if (!secondUrl) return;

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
            pitchSnapshotA: anchor.pitchSnapshot,
            pitchConfigA: anchor.pitchConfig,
            srcB: secondUrl,
            altB: "",
            pitchSnapshotB: null,
            pitchConfigB: null,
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
      pitchSnapshot: selectedImageState.pitchSnapshot,
      pitchConfig: selectedImageState.pitchConfigRaw,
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
      pitchSnapshot: selectedImageState.pitchSnapshot,
      pitchConfig: selectedImageState.pitchConfigRaw,
    };
    setPitchIntent("pairBesideSingle");
    setEditingPitchConfig(null);
    setPitchModalOpen(true);
  };

  const handleMergeWithNextImage = () => {
    if (!editor || !editor.isActive("image")) return;
    const { doc, selection } = editor.state;
    const rootIndex = selection.$from.index(0);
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
            pitchSnapshotA:
              firstNode.attrs.pitchSnapshot === "true" ? "true" : null,
            pitchConfigA: firstNode.attrs.pitchConfig
              ? String(firstNode.attrs.pitchConfig)
              : null,
            srcB: String(secondNode.attrs.src ?? ""),
            altB: String(secondNode.attrs.alt ?? ""),
            pitchSnapshotB:
              secondNode.attrs.pitchSnapshot === "true" ? "true" : null,
            pitchConfigB: secondNode.attrs.pitchConfig
              ? String(secondNode.attrs.pitchConfig)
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
      pitchSnapshotA?: string | null;
      pitchConfigA?: string | null;
      srcB?: string;
      altB?: string;
      pitchSnapshotB?: string | null;
      pitchConfigB?: string | null;
    };
    let tr = editor.state.tr.setNodeMarkup(resolved.from, undefined, {
      srcA: attrs.srcB ?? "",
      altA: attrs.altB ?? "",
      pitchSnapshotA: attrs.pitchSnapshotB ?? null,
      pitchConfigA: attrs.pitchConfigB ?? null,
      srcB: attrs.srcA ?? "",
      altB: attrs.altA ?? "",
      pitchSnapshotB: attrs.pitchSnapshotA ?? null,
      pitchConfigB: attrs.pitchConfigA ?? null,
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
            pitchSnapshot: selectedPairState.pitchSnapshotA,
            pitchConfig: selectedPairState.pitchConfigRawA,
          },
        },
        {
          type: "image",
          attrs: {
            src: selectedPairState.srcB,
            alt: selectedPairState.altB,
            pitchSnapshot: selectedPairState.pitchSnapshotB,
            pitchConfig: selectedPairState.pitchConfigRawB,
          },
        },
      ])
      .run();
  };

  const handleReplaceSideFile = (file: File | undefined) => {
    if (!file || !editor) return;
    const side = replaceSideTargetRef.current;
    const savedPos = selectedNodePosRef.current;
    void uploadSingleImageFile(file).then((url) => {
      if (!url || !editor) return;
      const pos = savedPos ?? selectedNodePosRef.current;
      if (pos === null) return;
      const node = editor.state.doc.nodeAt(pos);
      if (!node || node.type.name !== "imagePair") return;
      let tr = editor.state.tr.setNodeMarkup(pos, undefined, {
        ...node.attrs,
        ...(side === "first"
          ? { srcA: url, pitchSnapshotA: null, pitchConfigA: null }
          : { srcB: url, pitchSnapshotB: null, pitchConfigB: null }),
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
          pitchSnapshotA: "true",
          pitchConfigA: JSON.stringify(first.config),
          srcB: payload.url,
          altB: payload.alt,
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
              pitchSnapshotA: anchor.pitchSnapshot,
              pitchConfigA: anchor.pitchConfig,
              srcB: payload.url,
              altB: payload.alt,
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
                pitchSnapshotA: "true",
                pitchConfigA: serializedConfig,
              }
            : {
                srcB: payload.url,
                altB: payload.alt,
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
  const isArabicContent = contentDir === "rtl";
  const activePairStep: 1 | 2 | null =
    pitchIntent === "newPairStep1"
      ? 1
      : pitchIntent === "newPairStep2"
        ? 2
        : null;

  const filteredPickerPlayers = useMemo(() => {
    const q = playerPickerQuery.trim().toLowerCase();
    if (!q) return players.slice(0, 40);
    return players
      .filter(
        (p) =>
          p.webName.toLowerCase().includes(q) ||
          (p.webNameAr ?? "").toLowerCase().includes(q) ||
          p.teamShort.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [players, playerPickerQuery]);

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

      {/* Structured 2-Row Editor Toolbar */}
      <div className="editor-toolbar-bar relative">
        {/* Row 1: Grouped Text Formatting & Undo/Redo */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200/80 px-2 py-1.5">
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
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

            <div aria-hidden="true" className="mx-0.5 h-4 w-px bg-slate-200" />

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

          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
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

          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
            <ToolbarBtn
              title={tb.alignStart}
              active={editor?.isActive({ textAlign: "start" })}
              onClick={() => editor?.chain().focus().setTextAlign("start").run()}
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

          <div className="ms-auto inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-slate-200/85 bg-white p-0.5">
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

        {/* Floating Emoji Tray (outside overflow-x-auto so never clipped) */}
        {emojiOpen ? (
          <div className="absolute start-2 top-11 z-30 w-64 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl">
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

        {/* Row 2: Symmetrical Media & FPL Blocks Grid on Mobile, Single Bar on Desktop */}
        <div className="grid grid-cols-2 gap-1.5 p-2 sm:flex sm:flex-wrap sm:items-center">
          {/* Pitch Builder Actions */}
          <button
            type="button"
            onClick={handleOpenNewPitchModal}
            className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-navy px-2.5 text-xs font-extrabold text-pitch shadow-xs transition-colors hover:bg-navy-light"
          >
            <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{tb.insertPitch}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenNewPitchPairModal}
            className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-pitch-strong/35 bg-pitch-soft px-2.5 text-xs font-extrabold text-pitch-strong transition-colors hover:bg-pitch/20"
          >
            <Columns2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{tb.insertPitchPair}</span>
          </button>

          {/* Image, Image Pair & Inline FPL Player Card */}
          <div className="col-span-2 grid grid-cols-3 gap-1.5 sm:contents">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2 text-chip-gw font-extrabold text-navy transition-colors hover:bg-slate-100 disabled:opacity-50 sm:px-2.5 sm:text-xs"
            >
              {isUploading ? (
                <Spinner className="size-3.5 shrink-0" />
              ) : (
                <ImagePlus
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-action"
                />
              )}
              <span className="truncate">
                {isUploading ? copy.uploadingImage : tb.insertImage}
              </span>
            </button>

            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                pendingFirstPairUrlRef.current = null;
                pairInputRef.current?.click();
              }}
              className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2 text-chip-gw font-extrabold text-navy transition-colors hover:bg-slate-100 disabled:opacity-50 sm:px-2.5 sm:text-xs"
            >
              <Columns2
                aria-hidden="true"
                className="size-3.5 shrink-0 text-pitch-strong"
              />
              <span className="truncate">{tb.insertImagePair}</span>
            </button>

            <button
              type="button"
              onClick={() => setPlayerPickerOpen(true)}
              className="inline-flex h-8.5 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-action/30 bg-sky-soft/65 px-2 text-chip-gw font-extrabold text-action transition-colors hover:bg-sky-soft sm:px-2.5 sm:text-xs"
            >
              <UserPlus aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{tb.insertPlayerCard}</span>
            </button>
          </div>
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

      {/* Inline FPL Player Card Picker Dialog */}
      <Dialog open={playerPickerOpen} onOpenChange={setPlayerPickerOpen}>
        <DialogContent className="grid-cols-1 max-h-[85dvh] gap-3 overflow-hidden p-4 sm:max-w-md">
          <DialogHeader className="pe-6 text-start">
            <DialogTitle className="font-heading text-base font-extrabold text-navy">
              {tb.playerPickerTitle}
            </DialogTitle>
          </DialogHeader>

          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={playerPickerQuery}
              onChange={(e) => setPlayerPickerQuery(e.target.value)}
              placeholder={tb.playerPickerSearch}
              className="ps-9"
            />
          </div>

          <div className="max-h-80 space-y-1.5 overflow-y-auto pe-1">
            {filteredPickerPlayers.map((p) => {
              const displayName =
                isArabicContent && p.webNameAr ? p.webNameAr : p.webName;
              const priceMeta = format(dict.news.playerPriceMeta, {
                team: p.teamShort,
                pos: p.positionShort,
                price: (p.nowCost / 10).toFixed(1),
              });
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleInsertPlayerCard(p.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-start transition-colors hover:border-action hover:bg-sky-soft/40"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PlayerImage
                      code={p.code}
                      alt=""
                      size={40}
                      className="size-9 shrink-0 rounded-lg bg-slate-100 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <TeamBadge
                          code={p.teamCode}
                          shortName={p.teamShort}
                          className="size-4 shrink-0"
                        />
                        <p className="truncate text-xs font-extrabold text-navy sm:text-sm">
                          {displayName}
                        </p>
                      </div>
                      <p
                        dir="ltr"
                        className="mt-0.5 text-micro font-semibold text-muted-foreground"
                      >
                        {priceMeta}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {p.nextOpponentLabel ? (
                      <span
                        dir="ltr"
                        className="rounded-md bg-slate-100 px-1.5 py-0.5 text-micro font-bold text-slate-700"
                      >
                        {p.nextOpponentLabel}
                      </span>
                    ) : null}
                    <span
                      dir="ltr"
                      className="rounded-md bg-navy/8 px-1.5 py-0.5 text-chip-gw font-extrabold tabular-nums text-navy"
                    >
                      {p.totalPoints}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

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
