"use client";

import { useCallback, useRef, useState } from "react";
import ImageExtension from "@tiptap/extension-image";
import LinkExtension from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import TextAlign from "@tiptap/extension-text-align";
import Underline from "@tiptap/extension-underline";
import { NodeSelection } from "@tiptap/pm/state";
import { EditorContent, Node, useEditor, type Editor } from "@tiptap/react";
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
} from "lucide-react";
import { StaticPitchImageModal } from "@/components/admin/static-pitch-image-modal";
import { Spinner } from "@/components/ui/spinner";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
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
  const [pitchModalOpen, setPitchModalOpen] = useState(false);
  const [pitchIntent, setPitchIntent] =
    useState<PitchModalIntent>("insertSingle");
  const [editingPitchConfig, setEditingPitchConfig] =
    useState<StaticPitchSnapshotConfig | null>(null);

  const [selectedImageState, setSelectedImageState] =
    useState<SelectedSingleImageState | null>(null);
  const [selectedPairState, setSelectedPairState] =
    useState<SelectedPairState | null>(null);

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
    const singleNodeName = "image";
    const pairNodeName = "imagePair";

    if (ed.isActive(singleNodeName)) {
      const attrs = ed.getAttributes(singleNodeName) as {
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

      const rootIndex = ed.state.selection.$from.index(0);
      const nextImgRootIndex = findNextMergeableImageRootIndex(
        ed.state.doc,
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
      return;
    }

    if (ed.isActive(pairNodeName)) {
      const attrs = ed.getAttributes(pairNodeName) as {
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

    setSelectedImageState(null);
    setSelectedPairState(null);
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
    ],
    content: initialHtml ? normalizeSocialPastedHtml(initialHtml) : "",
    editorProps: {
      attributes: {
        dir: contentDir,
        class: "editorial-prose",
      },
      transformPastedHTML: (html) => normalizeSocialPastedHtml(html),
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

  const handleUpdateImageAttr = (
    patch: Partial<{ size: ImageSizeOption; align: ImageAlignOption }>
  ) => {
    if (!editor || !editor.isActive("image")) return;
    editor.chain().focus().updateAttributes("image", patch).run();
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
    const pairNodeName = "imagePair";
    if (!editor || !editor.isActive(pairNodeName)) return;
    const attrs = editor.getAttributes(pairNodeName) as {
      srcA?: string;
      altA?: string;
      pitchSnapshotA?: string | null;
      pitchConfigA?: string | null;
      srcB?: string;
      altB?: string;
      pitchSnapshotB?: string | null;
      pitchConfigB?: string | null;
    };
    editor
      .chain()
      .focus()
      .updateAttributes(pairNodeName, {
        srcA: attrs.srcB ?? "",
        altA: attrs.altB ?? "",
        pitchSnapshotA: attrs.pitchSnapshotB ?? null,
        pitchConfigA: attrs.pitchConfigB ?? null,
        srcB: attrs.srcA ?? "",
        altB: attrs.altA ?? "",
        pitchSnapshotB: attrs.pitchSnapshotA ?? null,
        pitchConfigB: attrs.pitchConfigA ?? null,
      })
      .run();
  };

  const handleSplitPair = () => {
    const pairNodeName = "imagePair";
    if (!editor || !editor.isActive(pairNodeName) || !selectedPairState) return;
    const range = captureCurrentSelectionRange();
    if (!range) return;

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
    const pairNodeName = "imagePair";
    if (!file || !editor) return;
    const side = replaceSideTargetRef.current;
    void uploadSingleImageFile(file).then((url) => {
      if (!url || !editor.isActive(pairNodeName)) return;
      editor
        .chain()
        .focus()
        .updateAttributes(
          pairNodeName,
          side === "first"
            ? { srcA: url, pitchSnapshotA: null, pitchConfigA: null }
            : { srcB: url, pitchSnapshotB: null, pitchConfigB: null }
        )
        .run();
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
      onClick={onClick}
      className={cn(
        "inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-slate-700 transition-colors focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40",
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

  const handleToggleBulletList = () => {
    editor?.chain().focus().toggleBulletList().run();
  };
  const handleToggleOrderedList = () => {
    editor?.chain().focus().toggleOrderedList().run();
  };
  const handleDeleteSelection = () => {
    editor?.chain().focus().deleteSelection().run();
  };
  const handleMoveUp = () => {
    if (editor) moveSelectedRootBlock(editor, "up");
  };
  const handleMoveDown = () => {
    if (editor) moveSelectedRootBlock(editor, "down");
  };

  return (
    <div className="editor-shell relative">
      {/* Main Formatting & Media Toolbar */}
      <div className="editor-toolbar-bar flex flex-wrap items-center gap-1 p-2">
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

        <div aria-hidden="true" className="mx-1 h-5 w-px bg-slate-200" />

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

        <div aria-hidden="true" className="mx-1 h-5 w-px bg-slate-200" />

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
          onClick={() => editor?.chain().focus().setTextAlign("center").run()}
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

        {/* Quick Emoji Picker Button */}
        <div className="relative">
          <ToolbarBtn
            title={tb.emoji}
            active={emojiOpen}
            onClick={() => setEmojiOpen((prev) => !prev)}
          >
            <SmilePlus aria-hidden="true" className="size-4" />
          </ToolbarBtn>

          {emojiOpen ? (
            <div className="absolute start-0 top-10 z-30 w-64 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-lg">
              <div className="grid grid-cols-8 gap-1">
                {QUICK_FPL_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => handleInsertEmoji(em)}
                    className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-base transition-transform hover:scale-125 hover:bg-slate-100"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div aria-hidden="true" className="mx-1 h-5 w-px bg-slate-200" />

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

        {/* Upload Single Image */}
        <button
          type="button"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-navy transition-colors hover:bg-slate-100 disabled:opacity-50"
        >
          {isUploading ? (
            <Spinner className="size-3.5" />
          ) : (
            <ImagePlus aria-hidden="true" className="size-3.5 text-action" />
          )}
          <span>{isUploading ? copy.uploadingImage : tb.insertImage}</span>
        </button>

        {/* Insert 2 Images Side-by-Side */}
        <button
          type="button"
          disabled={isUploading}
          onClick={() => {
            pendingFirstPairUrlRef.current = null;
            pairInputRef.current?.click();
          }}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-navy transition-colors hover:bg-slate-100 disabled:opacity-50"
        >
          <Columns2 aria-hidden="true" className="size-3.5 text-pitch-strong" />
          <span>{tb.insertImagePair}</span>
        </button>

        {/* Insert Single Static DoctorFPL Pitch Image (Unlimited anywhere!) */}
        <button
          type="button"
          onClick={handleOpenNewPitchModal}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-navy px-2.5 text-xs font-extrabold text-pitch transition-colors hover:bg-navy-light"
        >
          <LayoutGrid aria-hidden="true" className="size-3.5" />
          <span>{tb.insertPitch}</span>
        </button>

        {/* Insert 2 Static DoctorFPL Pitch Images Side-by-Side */}
        <button
          type="button"
          onClick={handleOpenNewPitchPairModal}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-xs font-extrabold text-pitch-strong transition-colors hover:bg-pitch/20"
        >
          <Columns2 aria-hidden="true" className="size-3.5" />
          <span>{tb.insertPitchPair}</span>
        </button>

        <div className="ms-auto flex items-center gap-0.5">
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

      {/* Contextual Bar when a Single Image or Single Pitch is Selected */}
      {selectedImageState && editor ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-sky-soft/45 px-3 py-1.5">
          {/* Size Segmented Control */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
            {(
              [
                ["sm", tb.imgSizeSm],
                ["md", tb.imgSizeMd],
                ["full", tb.imgSizeFull],
              ] as const
            ).map(([sz, label]) => (
              <button
                key={sz}
                type="button"
                onClick={() => handleUpdateImageAttr({ size: sz })}
                className={cn(
                  "cursor-pointer rounded-md px-2 py-1 text-micro font-extrabold transition-colors",
                  selectedImageState.size === sz
                    ? "bg-navy text-pitch"
                    : "text-slate-700 hover:bg-slate-100"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Logical Alignment Segmented Control */}
          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5">
            {(
              [
                ["start", tb.imgAlignStart],
                ["center", tb.imgAlignCenter],
                ["end", tb.imgAlignEnd],
              ] as const
            ).map(([al, label]) => (
              <button
                key={al}
                type="button"
                onClick={() => handleUpdateImageAttr({ align: al })}
                className={cn(
                  "cursor-pointer rounded-md px-2 py-1 text-micro font-extrabold transition-colors",
                  selectedImageState.align === al
                    ? "bg-navy text-pitch"
                    : "text-slate-700 hover:bg-slate-100"
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Move Up / Move Down */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              title={tb.imgMoveUp}
              aria-label={tb.imgMoveUp}
              onClick={handleMoveUp}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              title={tb.imgMoveDown}
              aria-label={tb.imgMoveDown}
              onClick={handleMoveDown}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>

          {/* Edit Pitch Snapshot if applicable */}
          {selectedImageState.pitchConfigRaw ? (
            <button
              type="button"
              onClick={handleEditSelectedPitch}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editSelectedPitch}</span>
            </button>
          ) : null}

          {/* Add Pitch Side-by-Side next to this block */}
          <button
            type="button"
            onClick={handleTriggerAddPitchBeside}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-navy px-2.5 text-micro font-extrabold text-pitch hover:bg-navy-light"
          >
            <LayoutGrid aria-hidden="true" className="size-3" />
            <span>{tb.addPitchBeside}</span>
          </button>

          {/* Add Uploaded Photo Side-by-Side next to this block */}
          <button
            type="button"
            onClick={handleTriggerAddPhotoBeside}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-extrabold text-navy hover:bg-slate-100"
          >
            <Columns2 aria-hidden="true" className="size-3 text-action" />
            <span>{tb.addPhotoBeside}</span>
          </button>

          {/* 1-Click Merge with Immediately Following Image/Pitch */}
          {selectedImageState.canMergeWithNext ? (
            <button
              type="button"
              onClick={handleMergeWithNextImage}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-action/30 bg-white px-2.5 text-micro font-extrabold text-action hover:bg-sky-soft/60"
            >
              <Columns2 aria-hidden="true" className="size-3" />
              <span>{tb.mergeWithNext}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleDeleteSelection}
            className="ms-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-micro font-extrabold text-danger hover:bg-danger/10"
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
            <span>{tb.imgRemove}</span>
          </button>
        </div>
      ) : null}

      {/* Contextual Bar when a Side-by-Side Pair (Photos or Pitches) is Selected */}
      {selectedPairState && editor ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-sky-soft/45 px-3 py-1.5">
          <button
            type="button"
            onClick={handleSwapPairSides}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-extrabold text-navy hover:bg-slate-100"
          >
            <ArrowLeftRight aria-hidden="true" className="size-3.5 text-action" />
            <span>{tb.pairSwap}</span>
          </button>

          <button
            type="button"
            onClick={handleSplitPair}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-extrabold text-navy hover:bg-slate-100"
          >
            <Rows2 aria-hidden="true" className="size-3.5 text-pitch-strong" />
            <span>{tb.splitPair}</span>
          </button>

          {selectedPairState.pitchConfigRawA ? (
            <button
              type="button"
              onClick={handleEditPairPitchFirst}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editFirstPitch}</span>
            </button>
          ) : null}

          {selectedPairState.pitchConfigRawB ? (
            <button
              type="button"
              onClick={handleEditPairPitchSecond}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-pitch-strong/35 bg-pitch-soft px-2.5 text-micro font-extrabold text-pitch-strong"
            >
              <Pencil aria-hidden="true" className="size-3" />
              <span>{tb.editSecondPitch}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleTriggerReplaceFirst}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-bold text-slate-700 hover:bg-slate-100"
          >
            <span>{tb.pairReplaceFirst}</span>
          </button>

          <button
            type="button"
            onClick={handleTriggerReplaceSecond}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-micro font-bold text-slate-700 hover:bg-slate-100"
          >
            <span>{tb.pairReplaceSecond}</span>
          </button>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              title={tb.imgMoveUp}
              aria-label={tb.imgMoveUp}
              onClick={handleMoveUp}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowUp aria-hidden="true" className="size-3.5" />
            </button>
            <button
              type="button"
              title={tb.imgMoveDown}
              aria-label={tb.imgMoveDown}
              onClick={handleMoveDown}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-navy hover:bg-slate-100"
            >
              <ArrowDown aria-hidden="true" className="size-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleDeleteSelection}
            className="ms-auto inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 text-micro font-extrabold text-danger hover:bg-danger/10"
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
