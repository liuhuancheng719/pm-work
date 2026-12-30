"use client";

import {
  createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent,
} from "react";
import {
  EditorContent, Extension, Node, NodeViewWrapper, ReactNodeViewRenderer, useEditor,
  type Editor, type NodeViewProps,
} from "@tiptap/react";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { TextStyle, FontSize } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Link from "@tiptap/extension-link";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Placeholder from "@tiptap/extension-placeholder";
import { Braces, Eye, GitBranch, Image as ImageIcon, Minus, Plus, Trash2 } from "lucide-react";
import type { AvailableMarker } from "@/types/workbench";
import { isPrdImage, isPrdLink, markdownToPrdHtml, prdDocumentToMarkdown } from "@/lib/prd-editor-markdown";
import { extractClipboardImageFiles, readImageFileAsDataUrl } from "@/lib/prd-image-upload";
import { CommandList, PrdToolbar, getInsertCommands } from "./PrdToolbar";
import styles from "./PrdPreview.module.css";

export interface PrdFocusRequest {
  token: number;
  anchorText: string;
  section: string;
}

export interface PrdPreviewProps {
  markdown: string;
  markers: AvailableMarker[];
  onPreviewImage: (img: { src: string; title: string; token: string }) => void;
  editable?: boolean;
  onChange?: (nextMarkdown: string) => void;
  onCommit?: (nextMarkdown: string) => void;
  onUploadImages?: (files: File[]) => Promise<AvailableMarker[]>;
  focusRequest?: PrdFocusRequest | null;
  onFocusHandled?: (matched: boolean) => void;
  onFullscreenChange?: (fullscreen: boolean) => void;
}

const ImageContext = createContext<{
  markers: Map<string, AvailableMarker>;
  onPreviewImage: PrdPreviewProps["onPreviewImage"];
  editable: boolean;
} | null>(null);

function PrdImageView({ node, deleteNode }: NodeViewProps) {
  const context = useContext(ImageContext);
  const { markerId, alt, title, src: imageSrc } = node.attrs;
  const marker = context?.markers.get(markerId);
  const label = marker?.label || title || alt || (markerId ? "未匹配配图：" + markerId : "文档图片");
  const value = marker?.src || imageSrc || "";
  const src = isPrdImage(value) ? value : "";
  const [imgError, setImgError] = useState(false);
  useEffect(() => {
    setImgError(false);
  }, [src]);
  const token = markerId ? "{{IMAGE:" + markerId + "}}" : "![" + (alt || "") + "](" + value + ")";
  const Icon = marker?.isFlowchart ? GitBranch : ImageIcon;
  const previewable = Boolean((src && !imgError) || marker?.isFlowchart);
  const displayLabel = imgError
    ? `${label}（外链无法加载，请截图粘贴或点「+ 插入 → 上传本地图片」）`
    : label;
  const cardLabel = <><Icon size={15} aria-hidden="true" /><span>{displayLabel}</span></>;

  return (
    <NodeViewWrapper as="span" className={styles.imageNode}>
      <span className={styles.imageCard}>
        {previewable ? (
          <button
            type="button"
            contentEditable={false}
            className={styles.imagePreview}
            aria-label={"查看配图：" + label}
            onClick={() => context?.onPreviewImage({ src, title: label, token })}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {src && <img src={src} alt={label} loading="lazy" onError={() => setImgError(true)} />}
            <span className={styles.imageCaption}>{cardLabel}<Eye size={15} aria-hidden="true" /></span>
          </button>
        ) : <span className={styles.imageCaption}>{cardLabel}</span>}
        {context?.editable && (
          <button type="button" contentEditable={false} className={styles.removeImage}
            title="删除配图" aria-label={"删除配图：" + label}
            onMouseDown={(event) => event.preventDefault()} onClick={deleteNode}>
            <Trash2 size={15} />
          </button>
        )}
      </span>
    </NodeViewWrapper>
  );
}

const PrdImage = Node.create({
  name: "prdImage",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      markerId: { default: null, parseHTML: (element) => element.getAttribute("data-prd-marker") },
      src: { default: null },
      alt: { default: null },
      title: { default: null },
    };
  },
  parseHTML() {
    return [
      { tag: "span[data-prd-marker]" },
      { tag: "img[src]", getAttrs: (element) => isPrdImage(element.getAttribute("src") ?? "") ? null : false },
    ];
  },
  renderHTML({ node }) {
    const { markerId, src, alt, title } = node.attrs;
    return markerId ? ["span", { "data-prd-marker": markerId }]
      : ["img", { src, alt, title }];
  },
  renderText({ node }) {
    return node.attrs.markerId ? "{{IMAGE:" + node.attrs.markerId + "}}" : node.attrs.alt ?? "";
  },
  addNodeView() {
    return ReactNodeViewRenderer(PrdImageView, { as: "span" });
  },
});

const PENDING_CONFIRM_KEYWORD = "待确认";

function findPendingConfirmRanges(doc: Editor["state"]["doc"]): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    let idx = node.text.indexOf(PENDING_CONFIRM_KEYWORD);
    while (idx !== -1) {
      ranges.push({
        from: pos + idx,
        to: pos + idx + PENDING_CONFIRM_KEYWORD.length,
      });
      idx = node.text.indexOf(PENDING_CONFIRM_KEYWORD, idx + PENDING_CONFIRM_KEYWORD.length);
    }
  });
  return ranges;
}

const PendingConfirmHighlight = Extension.create({
  name: "pendingConfirmHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("pendingConfirmHighlight"),
        props: {
          decorations(state) {
            const decorations = findPendingConfirmRanges(state.doc).map(({ from, to }) =>
              Decoration.inline(from, to, { class: styles.pendingConfirm })
            );
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});

const extensions = [
  StarterKit.configure({ link: false, underline: false }),
  Underline, TextStyle, FontSize, Color,
  Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  TaskList, TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node) => node.textContent || "待办事项" },
  }),
  Link.configure({
    autolink: false,
    openOnClick: "whenNotEditable",
    isAllowedUri: isPrdLink,
  }),
  Table.configure({ renderWrapper: true }), TableRow, TableHeader, TableCell,
  Placeholder.configure({ placeholder: "输入正文，或键入 / 插入内容" }),
  PrdImage,
  PendingConfirmHighlight,
];

function normalizeForMatch(text: string) {
  return text.replace(/[`*_~#>|\s·•\-—–：:，,。.;；（）()【】[\]「」“”"']/g, "").toLowerCase();
}

function findFocusTarget(editor: Editor, { anchorText, section }: PrdFocusRequest) {
  const headingSelector = "h1,h2,h3,h4,h5,h6";
  const targets = Array.from(editor.view.dom.querySelectorAll<HTMLElement>(headingSelector + ",p,pre"));
  const anchor = anchorText.trim();
  const normalized = normalizeForMatch(anchor);
  const literal = anchor && targets.find((element) => element.textContent.includes(anchor));
  if (literal) return literal;
  const approximate = normalized.length >= 4 && targets.find((element) => {
    const value = normalizeForMatch(element.textContent);
    return value.includes(normalized) || (normalized.length > 14 && value.includes(normalized.slice(0, 14)));
  });
  if (approximate) return approximate;
  const full = normalizeForMatch(section);
  const shortened = normalizeForMatch(section.trim().replace(/^[第\d.\s、章节]+/, ""));
  return full.length >= 2 ? targets.find((element) => {
    if (!element.matches(headingSelector)) return false;
    const value = normalizeForMatch(element.textContent);
    return value && (value.includes(full) || full.includes(value) || (shortened.length >= 2 && value.includes(shortened)));
  }) : undefined;
}

function getSlashQuery(editor: Editor | null, editable: boolean) {
  if (!editor || !editable || !editor.state.selection.empty) return null;
  const { $from } = editor.state.selection;
  if (!$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return null;
  const text = $from.parent.textBetween(0, $from.parentOffset, "", "\ufffc");
  const match = /(?:^|\s)\/([^\s/\ufffc]*)$/.exec(text);
  return match ? { from: $from.pos - match[1].length - 1, to: $from.pos, query: match[1] } : null;
}

export function PrdPreview({
  markdown, markers, onPreviewImage, editable = false, onChange, onCommit, onUploadImages,
  focusRequest = null, onFocusHandled, onFullscreenChange,
}: PrdPreviewProps) {
  const canEdit = Boolean(editable && onChange);
  const source = useRef({ current: markdown, original: markdown, canonical: "", committed: markdown });
  const root = useRef<HTMLElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const slashPopup = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onUploadImagesRef = useRef(onUploadImages);
  onUploadImagesRef.current = onUploadImages;
  const editorRef = useRef<Editor | null>(null);
  const handledFocus = useRef<number | null>(null);
  const highlight = useRef<{ element: HTMLElement; timer: number } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [dismissedSlash, setDismissedSlash] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [tableBarPos, setTableBarPos] = useState<{ top: number; left: number } | null>(null);

  async function insertLocalImageFiles(files: File[]) {
    const instance = editorRef.current;
    if (!instance || !instance.isEditable || files.length === 0) return;
    const uploader = onUploadImagesRef.current;
    if (uploader) {
      const created = await uploader(files).catch(() => []);
      if (!created.length) return;
      instance
        .chain()
        .focus()
        .insertContent(
          created.map((marker) => ({
            type: "paragraph",
            content: [{ type: "prdImage", attrs: { markerId: marker.id } }],
          }))
        )
        .run();
      return;
    }
    const nodes: Array<{ type: "paragraph"; content: Array<{ type: "prdImage"; attrs: { src: string; alt: string } }> }> = [];
    for (const file of files) {
      const dataUrl = await readImageFileAsDataUrl(file).catch(() => "");
      if (!dataUrl) continue;
      nodes.push({
        type: "paragraph",
        content: [{ type: "prdImage", attrs: { src: dataUrl, alt: file.name || "上传图片" } }],
      });
    }
    if (nodes.length > 0) {
      instance.chain().focus().insertContent(nodes).run();
    }
  }

  useEffect(() => {
    onFullscreenChange?.(fullscreen);
    if (!fullscreen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      onFullscreenChange?.(false);
    };
  }, [fullscreen, onFullscreenChange]);

  const editor = useEditor({
    extensions,
    content: markdownToPrdHtml(markdown),
    editable: canEdit,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { role: "textbox", "aria-label": "PRD 文档", "aria-multiline": "true" },
      handlePaste: (_view, event) => {
        if (!canEdit) return false;
        const imageFiles = extractClipboardImageFiles(event.clipboardData);
        if (imageFiles.length === 0) return false;
        event.preventDefault();
        void insertLocalImageFiles(imageFiles);
        return true;
      },
      handleDrop: (_view, event, _slice, moved) => {
        if (!canEdit || moved) return false;
        const imageFiles = extractClipboardImageFiles(event.dataTransfer);
        if (imageFiles.length === 0) return false;
        event.preventDefault();
        void insertLocalImageFiles(imageFiles);
        return true;
      },
    },
    onCreate: ({ editor: instance }) => {
      source.current.canonical = prdDocumentToMarkdown(instance.getJSON());
    },
    onUpdate: ({ editor: instance }) => {
      if (!instance.isEditable) return;
      const canonical = prdDocumentToMarkdown(instance.getJSON());
      const snapshot = source.current;
      const next = canonical === snapshot.canonical ? snapshot.original : canonical;
      if (next === snapshot.current) return;
      snapshot.current = next;
      onChange?.(next);
    },
  });

  useEffect(() => {
    editorRef.current = editor;
    if (!editor) return;
    editor.setEditable(canEdit, false);
    editor.view.dom.setAttribute("aria-readonly", String(!canEdit));
  }, [editor, canEdit]);

  const inTable = Boolean(editor && canEdit && editor.isActive("table"));

  useEffect(() => {
    if (!editor || !inTable) {
      setTableBarPos(null);
      return;
    }
    const updatePosition = () => {
      const container = scrollBodyRef.current;
      if (!container) return;
      const domAtPos = editor.view.domAtPos(editor.state.selection.from);
      const rawNode = domAtPos.node;
      const el = rawNode instanceof HTMLElement ? rawNode : rawNode.parentElement;
      const tableEl = el?.closest(".tableWrapper, table");
      if (!tableEl) {
        setTableBarPos(null);
        return;
      }
      const containerRect = container.getBoundingClientRect();
      const tableRect = tableEl.getBoundingClientRect();
      setTableBarPos({
        top: Math.max(6, tableRect.top - containerRect.top + container.scrollTop - 38),
        left: Math.max(8, tableRect.left - containerRect.left + container.scrollLeft),
      });
    };
    updatePosition();
    editor.on("selectionUpdate", updatePosition);
    editor.on("update", updatePosition);
    window.addEventListener("resize", updatePosition);
    return () => {
      editor.off("selectionUpdate", updatePosition);
      editor.off("update", updatePosition);
      window.removeEventListener("resize", updatePosition);
    };
  }, [editor, inTable]);

  useEffect(() => {
    if (!editor || markdown === source.current.current) return;
    editor.chain().setContent(markdownToPrdHtml(markdown), { emitUpdate: false })
      .setMeta("addToHistory", false).run();
    source.current = {
      current: markdown,
      original: markdown,
      canonical: prdDocumentToMarkdown(editor.getJSON()),
      committed: markdown,
    };
  }, [editor, markdown]);

  const markerContext = useMemo(() => ({
    markers: new Map(markers.map((marker) => [marker.id, marker])),
    onPreviewImage,
    editable: canEdit,
  }), [markers, onPreviewImage, canEdit]);

  const doc = editor?.state.doc;
  const { headings, characterCount } = useMemo(() => {
    const headings: { position: number; level: number; text: string }[] = [];
    doc?.descendants((node, position) => {
      if (node.type.name === "heading" && node.textContent.trim()) {
        headings.push({ position, level: node.attrs.level, text: node.textContent });
      }
    });
    return { headings, characterCount: Array.from(doc?.textContent.replace(/\s/g, "") ?? "").length };
  }, [doc]);

  function jumpTo(element: HTMLElement) {
    if (highlight.current) {
      window.clearTimeout(highlight.current.timer);
      highlight.current.element.classList.remove(styles.focusTarget);
    }
    element.classList.add(styles.focusTarget);
    element.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "center",
      inline: "nearest",
    });
    highlight.current = { element, timer: window.setTimeout(() => {
      element.classList.remove(styles.focusTarget);
      highlight.current = null;
    }, 2600) };
  }

  useEffect(() => {
    if (!editor || !focusRequest || focusRequest.token === handledFocus.current) return;
    handledFocus.current = focusRequest.token;
    const target = findFocusTarget(editor, focusRequest);
    if (target) jumpTo(target);
    onFocusHandled?.(Boolean(target));
  }, [editor, focusRequest, onFocusHandled]);

  useEffect(() => () => {
    if (highlight.current) window.clearTimeout(highlight.current.timer);
  }, []);

  const commands = useMemo(
    () => getInsertCommands(markers, canEdit ? () => fileInputRef.current?.click() : undefined),
    [markers, canEdit]
  );
  const slash = getSlashQuery(editor, canEdit);
  const slashFrom = slash?.from;
  const slashText = slash?.query;
  const showSlash = slashFrom !== undefined && slashFrom !== dismissedSlash;
  const slashOptions = showSlash ? commands.filter(({ label, keywords, outsideTable }) =>
    (!outsideTable || !editor?.isActive("table")) &&
    (label + " " + keywords).toLowerCase().includes(slashText?.toLowerCase() ?? "")
  ) : [];

  useEffect(() => {
    if (slashFrom === undefined) setDismissedSlash(null);
    setSlashIndex(0);
  }, [slashFrom, slashText]);

  useLayoutEffect(() => {
    const popup = slashPopup.current;
    if (!editor || !popup || !root.current || slashFrom === undefined || !showSlash) return;
    const caret = editor.view.coordsAtPos(slashFrom + 1);
    const bounds = root.current.getBoundingClientRect();
    const width = popup.offsetWidth;
    popup.style.left = Math.max(0, Math.min(caret.left - bounds.left, bounds.width - width)) + "px";
    const scrollBody = root.current.parentElement?.getBoundingClientRect();
    const availableBottom = Math.min(scrollBody?.bottom ?? window.innerHeight, window.innerHeight);
    const openAbove = caret.bottom + popup.offsetHeight + 8 > availableBottom &&
      caret.top - popup.offsetHeight > Math.max(scrollBody?.top ?? 0, 0);
    popup.style.top = (openAbove ? caret.top - popup.offsetHeight - 5 : caret.bottom + 5) - bounds.top + "px";
  }, [editor, slashFrom, slashOptions.length, showSlash]);

  useEffect(() => {
    const popup = slashPopup.current;
    const item = popup?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!popup || !item) return;
    if (item.offsetTop < popup.scrollTop) popup.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > popup.scrollTop + popup.clientHeight) {
      popup.scrollTop = item.offsetTop + item.offsetHeight - popup.clientHeight;
    }
  }, [slashIndex]);

  function commit() {
    const snapshot = source.current;
    if (snapshot.committed === snapshot.current || !onCommit) return;
    snapshot.committed = snapshot.current;
    onCommit(snapshot.current);
  }

  function runSlash(index: number) {
    const command = slashOptions[index];
    if (!editor || !slash || !command) return;
    command.run(editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }));
  }

  function onEditorKey(event: KeyboardEvent) {
    if (!canEdit || event.nativeEvent.isComposing) return;
    if ((event.metaKey || event.ctrlKey) && (event.key.toLowerCase() === "s" || event.key === "Enter")) {
      event.preventDefault();
      commit();
      return;
    }
    if (!showSlash) return;
    if (event.key === "Escape") setDismissedSlash(slashFrom ?? null);
    else if (event.key === "Enter" && slashOptions.length) runSlash(Math.min(slashIndex, slashOptions.length - 1));
    else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && slashOptions.length) {
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setSlashIndex((current) => (current + direction + slashOptions.length) % slashOptions.length);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const pendingIndexRef = useRef(-1);
  const pendingRanges = editor ? findPendingConfirmRanges(editor.state.doc) : [];

  function jumpToNextPending() {
    if (!editor || pendingRanges.length === 0) return;
    const nextIdx = (pendingIndexRef.current + 1) % pendingRanges.length;
    pendingIndexRef.current = nextIdx;
    const range = pendingRanges[nextIdx];
    editor.chain().setTextSelection(range).scrollIntoView().run();
  }

  return (
    <>
      {fullscreen && (
        <div
          className={styles.fullscreenBackdrop}
          onClick={() => setFullscreen(false)}
          aria-hidden="true"
        />
      )}
      <article ref={root} className={`${styles.root} ${fullscreen ? styles.fullscreen : ""}`} onKeyDownCapture={onEditorKey}
        onBlur={(event) => {
          if (event.currentTarget.contains(event.relatedTarget)) return;
          if (slashFrom !== undefined) setDismissedSlash(slashFrom);
          if (canEdit) commit();
        }}>
        {editor && canEdit && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []).filter((f) =>
                  f.type.startsWith("image/")
                );
                event.target.value = "";
                if (picked.length > 0) {
                  void insertLocalImageFiles(picked);
                }
              }}
            />
            <PrdToolbar
              editor={editor}
              commands={commands}
              fullscreen={fullscreen}
              onToggleFullscreen={() => setFullscreen((prev) => !prev)}
            />
          </>
        )}
      <div ref={scrollBodyRef} className={styles.scrollBody}>
        {inTable && tableBarPos && editor && (
          <div
            className={styles.floatingTableBar}
            style={{ top: tableBarPos.top, left: tableBarPos.left }}
            role="toolbar"
            aria-label="表格行列操作"
            onMouseDown={(event) => event.preventDefault()}
          >
            <button
              type="button"
              className={styles.tool}
              title="在上方插入行"
              onClick={() => editor.chain().focus().addRowBefore().run()}
            >
              <Plus size={13} aria-hidden="true" />
              <span>上行</span>
            </button>
            <button
              type="button"
              className={styles.tool}
              title="在下方插入行"
              onClick={() => editor.chain().focus().addRowAfter().run()}
            >
              <Plus size={13} aria-hidden="true" />
              <span>下行</span>
            </button>
            <button
              type="button"
              className={styles.tool}
              title="在左侧插入列"
              onClick={() => editor.chain().focus().addColumnBefore().run()}
            >
              <Plus size={13} aria-hidden="true" />
              <span>左列</span>
            </button>
            <button
              type="button"
              className={styles.tool}
              title="在右侧插入列"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
            >
              <Plus size={13} aria-hidden="true" />
              <span>右列</span>
            </button>
            <button
              type="button"
              className={styles.tool}
              title="删除当前行"
              onClick={() => editor.chain().focus().deleteRow().run()}
            >
              <Minus size={13} aria-hidden="true" />
              <span>删行</span>
            </button>
            <button
              type="button"
              className={styles.tool}
              title="删除当前列"
              onClick={() => editor.chain().focus().deleteColumn().run()}
            >
              <Minus size={13} aria-hidden="true" />
              <span>删列</span>
            </button>
            <button
              type="button"
              className={styles.tool}
              data-danger="true"
              title="删除整个表格"
              onClick={() => editor.chain().focus().deleteTable().run()}
            >
              <Trash2 size={13} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className={styles.document}>
          <ImageContext.Provider value={markerContext}>
            <EditorContent editor={editor} className={styles.content} />
          </ImageContext.Provider>
          {editor && headings.length > 0 && (
            <nav className={styles.outline} aria-label="文档大纲">
              <div className={styles.outlineItems}>
                {headings.map(({ position, level, text }) => (
                  <button key={position} type="button" aria-label={text} title={text}
                    data-level={Math.min(level, 4)}
                    onClick={() => {
                      const element = editor.view.nodeDOM(position);
                      if (element instanceof HTMLElement) jumpTo(element);
                    }}>
                    <span aria-hidden="true" />
                    <span>{text}</span>
                  </button>
                ))}
              </div>
            </nav>
          )}
        </div>
        {editor && (
          <div className={styles.count}>
            <span>{characterCount.toLocaleString("zh-CN")} 个字</span>
            {pendingRanges.length > 0 && (
              <button
                type="button"
                className={styles.pendingCountBtn}
                onMouseDown={(event) => event.preventDefault()}
                onClick={jumpToNextPending}
                title="点击跳转到下一处「待确认」"
              >
                待确认 {pendingRanges.length} 处
              </button>
            )}
          </div>
        )}
      </div>
      {editor && showSlash && (
        <CommandList ref={slashPopup} className={styles.slashMenu} commands={slashOptions} label="斜杠命令"
          activeIndex={Math.min(slashIndex, slashOptions.length - 1)} onSelect={runSlash}
          empty={<><Braces size={14} /> 没有匹配的命令</>} />
      )}
    </article>
    </>
  );
}
