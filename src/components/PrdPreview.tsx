"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { marked, type Token, type Tokens } from "marked";
import {
  AlignLeft,
  Check,
  Eye,
  GitBranch,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Plus,
  Table2,
  Trash2,
} from "lucide-react";
import type { AvailableMarker } from "@/types/workbench";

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
  focusRequest?: PrdFocusRequest | null;
  onFocusHandled?: (matched: boolean) => void;
}

interface IndexedBlock {
  token: Token;
  start: number;
  end: number;
}

type InsertBlockKind = "h2" | "h3" | "paragraph" | "table";

const INSERT_OPTIONS: {
  kind: InsertBlockKind;
  label: string;
  snippet: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { kind: "h2", label: "主标题", snippet: "## 新主标题", icon: Heading2 },
  { kind: "h3", label: "副标题", snippet: "### 新副标题", icon: Heading3 },
  { kind: "paragraph", label: "正文", snippet: "请输入正文内容", icon: AlignLeft },
  {
    kind: "table",
    label: "表格",
    snippet: "| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |",
    icon: Table2,
  },
];

type ActiveEdit =
  | {
      kind: "block";
      blockIndex: number;
      start: number;
      end: number;
      prefix: string;
      trailing: string;
      value: string;
      original: string;
      headingDepth?: number;
      isCode?: boolean;
      selectAll?: boolean;
    }
  | {
      kind: "cell";
      blockIndex: number;
      start: number;
      end: number;
      trailing: string;
      rowIndex: number;
      colIndex: number;
      value: string;
      original: string;
      selectAll?: boolean;
    };

function serializeMarkdownTable(
  header: string[],
  align: Array<"left" | "center" | "right" | null>,
  rows: string[][]
): string {
  const escapeCell = (val: string) =>
    val.replace(/\r?\n/g, "<br>").replace(/\|/g, "\\|").trim();
  const alignToken = (a: "left" | "center" | "right" | null) => {
    if (a === "center") return ":---:";
    if (a === "right") return "---:";
    if (a === "left") return ":---";
    return "---";
  };
  const lines = [
    `| ${header.map(escapeCell).join(" | ")} |`,
    `| ${header.map((_, i) => alignToken(align[i] ?? null)).join(" | ")} |`,
    ...rows.map((r) => `| ${header.map((_, i) => escapeCell(r[i] ?? "")).join(" | ")} |`),
  ];
  return lines.join("\n");
}

function unescapeCellForEdit(text: string): string {
  return text.replace(/<br\s*\/?>/gi, "\n").replace(/\\\|/g, "|");
}

function normalizeForMatch(text: string): string {
  return text.replace(/[`*_~#>|\s·•\-—–：:，,。.;；（）()【】[\]「」""'']/g, "").toLowerCase();
}

function findMatchingTarget(
  blocks: IndexedBlock[],
  anchorText: string,
  section: string
): { blockIndex: number; tableCell?: { rowIndex: number; colIndex: number; text: string } } | null {
  const rawAnchor = anchorText.trim();
  const normAnchor = normalizeForMatch(rawAnchor);
  const shortAnchor = normAnchor.length > 14 ? normAnchor.slice(0, 14) : normAnchor;

  const findTableCell = (
    tableToken: Tokens.Table
  ): { rowIndex: number; colIndex: number; text: string } | undefined => {
    if (!rawAnchor) return undefined;
    for (let c = 0; c < tableToken.header.length; c++) {
      const txt = tableToken.header[c]?.text ?? "";
      if (
        txt.includes(rawAnchor) ||
        (normAnchor.length >= 3 && normalizeForMatch(txt).includes(normAnchor))
      ) {
        return { rowIndex: -1, colIndex: c, text: txt };
      }
    }
    for (let r = 0; r < tableToken.rows.length; r++) {
      const row = tableToken.rows[r] ?? [];
      for (let c = 0; c < row.length; c++) {
        const txt = row[c]?.text ?? "";
        if (
          txt.includes(rawAnchor) ||
          (normAnchor.length >= 3 && normalizeForMatch(txt).includes(normAnchor)) ||
          (shortAnchor.length >= 6 && normalizeForMatch(txt).includes(shortAnchor))
        ) {
          return { rowIndex: r, colIndex: c, text: txt };
        }
      }
    }
    return undefined;
  };

  if (rawAnchor) {
    // 1. Exact substring match
    let matchedIdx = -1;
    for (let i = 0; i < blocks.length; i++) {
      const token = blocks[i].token;
      if (token.type === "space" || token.type === "def") continue;
      if (token.raw.includes(rawAnchor)) {
        matchedIdx = i;
        if (token.type !== "heading") break;
      }
    }
    // 2. Normalized substring match
    if (matchedIdx === -1 && normAnchor.length >= 4) {
      for (let i = 0; i < blocks.length; i++) {
        const token = blocks[i].token;
        if (token.type === "space" || token.type === "def") continue;
        const normRaw = normalizeForMatch(token.raw);
        if (
          normRaw.includes(normAnchor) ||
          (shortAnchor.length >= 8 && normRaw.includes(shortAnchor))
        ) {
          matchedIdx = i;
          if (token.type !== "heading") break;
        }
      }
    }
    if (matchedIdx !== -1) {
      const matchedToken = blocks[matchedIdx].token;
      if (matchedToken.type === "table") {
        const tableCell = findTableCell(matchedToken as Tokens.Table);
        return { blockIndex: matchedIdx, tableCell };
      }
      return { blockIndex: matchedIdx };
    }
  }

  // 3. Fallback: match section heading
  const rawSection = section.trim();
  const normSection = normalizeForMatch(rawSection);
  const strippedSection = normalizeForMatch(rawSection.replace(/^[第\d.\s、章节]+/, ""));
  if (normSection.length >= 2) {
    for (let i = 0; i < blocks.length; i++) {
      const token = blocks[i].token;
      if (token.type !== "heading") continue;
      const normHeading = normalizeForMatch((token as Tokens.Heading).text);
      if (
        normHeading.includes(normSection) ||
        normSection.includes(normHeading) ||
        (strippedSection.length >= 2 && normHeading.includes(strippedSection))
      ) {
        return { blockIndex: i };
      }
    }
  }

  return null;
}

function AutoSizeTextarea({
  value,
  onChange,
  onBlur,
  onKeyDown,
  className,
  ariaLabel,
  selectAllOnMount = false,
}: {
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  className: string;
  ariaLabel: string;
  selectAllOnMount?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    if (selectAllOnMount) {
      el.setSelectionRange(0, len);
    } else {
      el.setSelectionRange(len, len);
    }
  }, [selectAllOnMount]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      className={className}
    />
  );
}

const STANDALONE_MARKER_RE = /^`?\s*\{\{\s*IMAGE\s*:\s*([^\s{}]+)\s*\}\}\s*`?$/;
const EXACT_MARKER_RE = /^\{\{\s*IMAGE\s*:\s*([^\s{}]+)\s*\}\}$/;
const SPLIT_MARKER_RE = /(\{\{\s*IMAGE\s*:\s*[^\s{}]+\s*\}\})/g;
const BR_TAG_RE = /^<br\s*\/?>$/i;

function isSafeHref(href: string | undefined | null): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function isSafeImageSrc(src: string | undefined | null): boolean {
  if (!src) return false;
  const trimmed = src.trim();
  if (trimmed.startsWith("data:image/")) return true;
  return isSafeHref(trimmed);
}

function hasImageMarkerInTokens(tokens?: Token[]): boolean {
  if (!tokens?.length) return false;
  for (const token of tokens) {
    if (token.type === "codespan" && EXACT_MARKER_RE.test(token.text.trim())) {
      return true;
    }
    if (token.type === "text" && /\{\{\s*IMAGE\s*:\s*[^\s{}]+\s*\}\}/.test(token.text)) {
      return true;
    }
    if ("tokens" in token && Array.isArray(token.tokens) && hasImageMarkerInTokens(token.tokens)) {
      return true;
    }
  }
  return false;
}

function getAlignClass(align: "center" | "left" | "right" | null): string {
  if (align === "center") return "text-center";
  if (align === "right") return "text-right";
  return "text-left";
}

export function PrdPreview({
  markdown,
  markers,
  onPreviewImage,
  editable = false,
  onChange,
  onCommit,
  focusRequest = null,
  onFocusHandled,
}: PrdPreviewProps) {
  const canEdit = Boolean(editable && onChange);
  const [activeEdit, setActiveEdit] = useState<ActiveEdit | null>(null);
  const [openInsertSlot, setOpenInsertSlot] = useState<number | null>(null);
  const [highlightedBlockIdx, setHighlightedBlockIdx] = useState<number | null>(null);
  const ignoreBlurRef = useRef(false);
  const blockElementsRef = useRef<Map<number, HTMLElement>>(new Map());
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledFocusTokenRef = useRef<number | null>(null);
  const pendingFocusRef = useRef<
    | { kind: "block"; expectedStart: number }
    | { kind: "cell"; expectedStart: number; rowIndex: number; colIndex: number }
    | null
  >(null);

  const markerMap = useMemo(() => {
    const map = new Map<string, AvailableMarker>();
    for (const marker of markers) {
      map.set(marker.id, marker);
    }
    return map;
  }, [markers]);

  const blocks = useMemo<IndexedBlock[]>(() => {
    if (!markdown.trim()) return [];
    const lexed = marked.lexer(markdown, { gfm: true });
    const result: IndexedBlock[] = [];
    let cursor = 0;
    for (const token of lexed) {
      const len = token.raw.length;
      result.push({ token, start: cursor, end: cursor + len });
      cursor += len;
    }
    return result;
  }, [markdown]);

  useEffect(() => {
    if (!canEdit && activeEdit) {
      setActiveEdit(null);
      setOpenInsertSlot(null);
    }
  }, [canEdit, activeEdit]);

  useEffect(() => {
    if (!canEdit) return;
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;

    const targetIdx = blocks.findIndex(
      (b) => b.token.type !== "space" && b.token.type !== "def" && b.start >= pending.expectedStart
    );
    if (targetIdx === -1) return;

    if (pending.kind === "block") {
      startBlockEdit(targetIdx, true);
    } else {
      const targetBlock = blocks[targetIdx];
      if (targetBlock?.token.type === "table") {
        const tableToken = targetBlock.token as Tokens.Table;
        const cell = tableToken.rows[pending.rowIndex]?.[pending.colIndex];
        startCellEdit(targetIdx, pending.rowIndex, pending.colIndex, cell?.text ?? "", true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, canEdit]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!focusRequest || handledFocusTokenRef.current === focusRequest.token) return;
    handledFocusTokenRef.current = focusRequest.token;

    const target = findMatchingTarget(blocks, focusRequest.anchorText, focusRequest.section);
    if (!target) {
      onFocusHandled?.(false);
      return;
    }

    const { blockIndex, tableCell } = target;
    setHighlightedBlockIdx(blockIndex);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedBlockIdx((curr) => (curr === blockIndex ? null : curr));
    }, 2800);

    if (canEdit) {
      const targetToken = blocks[blockIndex]?.token;
      if (targetToken?.type === "table" && tableCell) {
        startCellEdit(blockIndex, tableCell.rowIndex, tableCell.colIndex, tableCell.text, false);
      } else if (targetToken && isBlockInlineEditable(targetToken)) {
        startBlockEdit(blockIndex, false);
      }
    }

    requestAnimationFrame(() => {
      const el = blockElementsRef.current.get(blockIndex);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    onFocusHandled?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest, blocks, canEdit]);

  function bindBlockElement(idx: number, el: HTMLElement | null) {
    if (el) {
      blockElementsRef.current.set(idx, el);
    } else {
      blockElementsRef.current.delete(idx);
    }
  }

  function shouldIgnoreBlockClick(e: React.MouseEvent): boolean {
    if (!canEdit) return true;
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button, textarea, input")) return true;
    if (typeof window !== "undefined" && window.getSelection()?.toString()) return true;
    return false;
  }

  function startBlockEdit(blockIndex: number, selectAll = false) {
    const block = blocks[blockIndex];
    if (!block) return;
    setOpenInsertSlot(null);
    const { token, start, end } = block;
    const trailing = token.raw.match(/\n+$/)?.[0] ?? "";
    const bodyWithoutTrailing = token.raw.slice(0, token.raw.length - trailing.length);

    if (token.type === "heading") {
      const heading = token as Tokens.Heading;
      const prefixMatch = bodyWithoutTrailing.match(/^(#{1,6}\s+)/);
      const prefix = prefixMatch ? prefixMatch[1] : `${"#".repeat(heading.depth)} `;
      const cleanText = prefixMatch
        ? bodyWithoutTrailing.slice(prefix.length)
        : heading.text;
      setActiveEdit({
        kind: "block",
        blockIndex,
        start,
        end,
        prefix,
        trailing,
        value: cleanText,
        original: cleanText,
        headingDepth: heading.depth,
        selectAll,
      });
      return;
    }

    setActiveEdit({
      kind: "block",
      blockIndex,
      start,
      end,
      prefix: "",
      trailing,
      value: bodyWithoutTrailing,
      original: bodyWithoutTrailing,
      isCode: token.type === "code",
      selectAll,
    });
  }

  function startCellEdit(
    blockIndex: number,
    rowIndex: number,
    colIndex: number,
    rawCellText: string,
    selectAll = false
  ) {
    const block = blocks[blockIndex];
    if (!block || block.token.type !== "table") return;
    setOpenInsertSlot(null);
    const trailing = block.token.raw.match(/\n+$/)?.[0] ?? "";
    const editableText = unescapeCellForEdit(rawCellText);
    setActiveEdit({
      kind: "cell",
      blockIndex,
      start: block.start,
      end: block.end,
      trailing,
      rowIndex,
      colIndex,
      value: editableText,
      original: editableText,
      selectAll,
    });
  }

  function handleInsertBlockAfter(afterBlockIndex: number, kind: InsertBlockKind) {
    if (!canEdit || !onChange) return;
    const option = INSERT_OPTIONS.find((item) => item.kind === kind);
    if (!option) return;

    const cutPos =
      afterBlockIndex >= 0 && blocks[afterBlockIndex]
        ? blocks[afterBlockIndex].end
        : markdown.length;
    const before = markdown.slice(0, cutPos).replace(/\n+$/, "");
    const after = markdown.slice(cutPos).replace(/^\n+/, "");
    const expectedStart = before ? before.length + 2 : 0;
    const trailingEof = markdown.endsWith("\n") ? "\n" : "";
    const nextMarkdown = [before, option.snippet, after].filter(Boolean).join("\n\n") + trailingEof;

    setOpenInsertSlot(null);
    setActiveEdit(null);
    if (kind === "table") {
      pendingFocusRef.current = {
        kind: "cell",
        expectedStart,
        rowIndex: 0,
        colIndex: 0,
      };
    } else {
      pendingFocusRef.current = {
        kind: "block",
        expectedStart,
      };
    }
    onChange(nextMarkdown);
    onCommit?.(nextMarkdown);
  }

  function handleAddTableRow(blockIndex: number) {
    if (!canEdit || !onChange) return;
    const block = blocks[blockIndex];
    if (!block || block.token.type !== "table") return;
    const tableToken = block.token as Tokens.Table;
    const trailing = block.token.raw.match(/\n+$/)?.[0] ?? "";

    const header = tableToken.header.map((c) => unescapeCellForEdit(c.text));
    const rows = tableToken.rows.map((row) => row.map((c) => unescapeCellForEdit(c.text)));
    const newRowIndex = rows.length;
    rows.push(header.map(() => ""));

    const serialized = serializeMarkdownTable(header, tableToken.align, rows);
    const nextMarkdown =
      markdown.slice(0, block.start) + serialized + trailing + markdown.slice(block.end);

    setActiveEdit(null);
    setOpenInsertSlot(null);
    pendingFocusRef.current = {
      kind: "cell",
      expectedStart: block.start,
      rowIndex: newRowIndex,
      colIndex: 0,
    };
    onChange(nextMarkdown);
    onCommit?.(nextMarkdown);
  }

  function handleDeleteBlock(blockIndex: number) {
    if (!canEdit || !onChange) return;
    const block = blocks[blockIndex];
    if (!block) return;

    const before = markdown.slice(0, block.start).replace(/\n+$/, "");
    const after = markdown.slice(block.end).replace(/^\n+/, "");
    const trailingEof = markdown.endsWith("\n") ? "\n" : "";
    const nextMarkdown =
      before && after
        ? `${before}\n\n${after}${trailingEof}`
        : (before || after) + (before || after ? trailingEof : "");

    ignoreBlurRef.current = true;
    setActiveEdit(null);
    setOpenInsertSlot(null);
    window.setTimeout(() => {
      ignoreBlurRef.current = false;
    }, 0);

    onChange(nextMarkdown);
    onCommit?.(nextMarkdown);
  }

  function cancelEdit() {
    ignoreBlurRef.current = true;
    setActiveEdit(null);
    window.setTimeout(() => {
      ignoreBlurRef.current = false;
    }, 0);
  }

  function commitEdit(currentEdit: ActiveEdit | null = activeEdit) {
    if (!currentEdit || !onChange) {
      setActiveEdit(null);
      return;
    }
    if (currentEdit.value === currentEdit.original) {
      setActiveEdit(null);
      return;
    }

    let nextMarkdown = markdown;
    if (currentEdit.kind === "block") {
      if (!currentEdit.value.trim()) {
        const before = markdown.slice(0, currentEdit.start).replace(/\n+$/, "");
        const after = markdown.slice(currentEdit.end).replace(/^\n+/, "");
        nextMarkdown = before && after ? `${before}\n\n${after}` : before || after;
      } else {
        const replacement = `${currentEdit.prefix}${currentEdit.value}${currentEdit.trailing}`;
        nextMarkdown =
          markdown.slice(0, currentEdit.start) + replacement + markdown.slice(currentEdit.end);
      }
    } else {
      const block = blocks[currentEdit.blockIndex];
      if (block && block.token.type === "table") {
        const tableToken = block.token as Tokens.Table;
        const header = tableToken.header.map((c, idx) =>
          currentEdit.rowIndex === -1 && idx === currentEdit.colIndex
            ? currentEdit.value
            : unescapeCellForEdit(c.text)
        );
        const rows = tableToken.rows.map((row, rIdx) =>
          row.map((c, cIdx) =>
            rIdx === currentEdit.rowIndex && cIdx === currentEdit.colIndex
              ? currentEdit.value
              : unescapeCellForEdit(c.text)
          )
        );
        const serialized = serializeMarkdownTable(header, tableToken.align, rows);
        nextMarkdown =
          markdown.slice(0, currentEdit.start) +
          serialized +
          currentEdit.trailing +
          markdown.slice(currentEdit.end);
      }
    }

    setActiveEdit(null);
    if (nextMarkdown !== markdown) {
      onChange(nextMarkdown);
      onCommit?.(nextMarkdown);
    }
  }

  function renderHeadingEditorClass(depth?: number): string {
    switch (depth) {
      case 1:
        return "text-[22px] font-bold tracking-tight text-[#18181b]";
      case 2:
        return "text-[17px] font-bold tracking-tight text-[#18181b]";
      case 3:
        return "text-[15px] font-semibold text-[#18181b]";
      case 4:
        return "text-[14px] font-semibold text-[#27272a]";
      default:
        return "text-[13.5px] font-semibold text-[#3f3f46]";
    }
  }

  function renderMarkerCard(id: string, key: string, compact = false): React.ReactNode {
    const token = `{{IMAGE:${id}}}`;
    const marker = markerMap.get(id);

    if (marker?.src) {
      const src = marker.src;
      return (
        <figure
          key={key}
          className={`${compact ? "my-2" : "my-5"} overflow-hidden rounded-2xl border border-black/[0.09] bg-white/85 shadow-[0_6px_20px_rgba(15,23,42,0.06)] transition hover:border-black/[0.16] hover:shadow-[0_10px_28px_rgba(15,23,42,0.09)]`}
        >
          <button
            type="button"
            onClick={() => onPreviewImage({ src, title: marker.label, token })}
            className="group relative flex w-full items-center justify-center overflow-hidden bg-[#f8f9fb]/90 p-3 sm:p-4"
            title={`点击查看大图：${marker.label}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={marker.label}
              className={`${compact ? "max-h-52" : "max-h-[420px]"} w-full rounded-lg object-contain transition duration-200 group-hover:scale-[1.01]`}
            />
            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#18181b]/82 px-3 py-1 text-xs font-medium text-white shadow-sm backdrop-blur-md transition group-hover:bg-[#18181b]">
              <Eye className="h-3.5 w-3.5" />
              查看大图
            </span>
          </button>
          <figcaption className="flex items-center justify-between gap-2 border-t border-black/[0.06] bg-white/75 px-4 py-2.5 text-xs text-[#52525b]">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#18181b]">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#71717a]" />
              <span className="truncate">{marker.label}</span>
            </span>
            <span className="shrink-0 text-[11px] text-[#71717a]">点击可放大查看</span>
          </figcaption>
        </figure>
      );
    }

    if (marker?.isFlowchart) {
      return (
        <figure
          key={key}
          className={`${compact ? "my-2" : "my-5"} overflow-hidden rounded-2xl border border-dashed border-black/[0.16] bg-white/70 transition hover:border-black/[0.28] hover:bg-white/90`}
        >
          <button
            type="button"
            onClick={() => onPreviewImage({ src: "", title: marker.label, token })}
            className="group flex w-full flex-col items-center justify-center gap-2 px-5 py-8 text-center"
            title={`点击渲染并查看：${marker.label}`}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-black/[0.06] text-[#18181b] transition group-hover:bg-[#18181b] group-hover:text-white">
              <GitBranch className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold text-[#18181b]">{marker.label}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] px-3 py-1 text-xs text-[#52525b] transition group-hover:bg-black/[0.09] group-hover:text-[#18181b]">
              <Eye className="h-3.5 w-3.5" />
              点击渲染并查看大图
            </span>
          </button>
        </figure>
      );
    }

    return (
      <span
        key={key}
        className="mx-0.5 inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-black/[0.045] px-2.5 py-0.5 align-middle text-xs font-medium text-[#71717a]"
      >
        <ImageIcon className="h-3 w-3 shrink-0" />
        <span>未匹配配图：{id}</span>
      </span>
    );
  }

  function renderTextWithMarkers(text: string, keyPrefix: string, compact = false): React.ReactNode {
    if (!/\{\{\s*IMAGE\s*:\s*[^\s{}]+\s*\}\}/.test(text)) {
      return text;
    }
    const parts = text.split(SPLIT_MARKER_RE);
    return parts.map((part, idx) => {
      if (!part) return null;
      const match = EXACT_MARKER_RE.exec(part);
      if (match) {
        return renderMarkerCard(match[1], `${keyPrefix}-m-${idx}`, compact);
      }
      return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
    });
  }

  function renderInlineTokens(inlineTokens: Token[] | undefined, keyPrefix: string, compact = false): React.ReactNode {
    if (!inlineTokens?.length) return null;
    return inlineTokens.map((token, idx) => {
      const key = `${keyPrefix}-${idx}`;
      switch (token.type) {
        case "text": {
          const textToken = token as Tokens.Text;
          if (textToken.tokens?.length) {
            return (
              <React.Fragment key={key}>
                {renderInlineTokens(textToken.tokens, key, compact)}
              </React.Fragment>
            );
          }
          return (
            <React.Fragment key={key}>
              {renderTextWithMarkers(textToken.text, key, compact)}
            </React.Fragment>
          );
        }
        case "escape": {
          const escToken = token as Tokens.Escape;
          return <React.Fragment key={key}>{escToken.text}</React.Fragment>;
        }
        case "strong": {
          const strongToken = token as Tokens.Strong;
          return (
            <strong key={key} className="font-semibold text-[#18181b]">
              {renderInlineTokens(strongToken.tokens, key, compact)}
            </strong>
          );
        }
        case "em": {
          const emToken = token as Tokens.Em;
          return (
            <em key={key} className="italic">
              {renderInlineTokens(emToken.tokens, key, compact)}
            </em>
          );
        }
        case "del": {
          const delToken = token as Tokens.Del;
          return (
            <del key={key} className="text-[#71717a] line-through">
              {renderInlineTokens(delToken.tokens, key, compact)}
            </del>
          );
        }
        case "codespan": {
          const codeToken = token as Tokens.Codespan;
          const markerMatch = EXACT_MARKER_RE.exec(codeToken.text.trim());
          if (markerMatch) {
            return renderMarkerCard(markerMatch[1], key, compact);
          }
          return (
            <code
              key={key}
              className="rounded-md border border-black/[0.08] bg-black/[0.045] px-1.5 py-0.5 font-mono text-[12.5px] text-[#18181b]"
            >
              {codeToken.text}
            </code>
          );
        }
        case "br":
          return <br key={key} />;
        case "link": {
          const linkToken = token as Tokens.Link;
          const content = linkToken.tokens?.length
            ? renderInlineTokens(linkToken.tokens, key, compact)
            : linkToken.text;
          if (!isSafeHref(linkToken.href)) {
            return <span key={key}>{content}</span>;
          }
          const isExternal = /^https?:\/\//i.test(linkToken.href.trim());
          return (
            <a
              key={key}
              href={linkToken.href}
              title={linkToken.title ?? undefined}
              target={isExternal ? "_blank" : undefined}
              rel={isExternal ? "noopener noreferrer" : undefined}
              className="font-medium text-[#18181b] underline decoration-black/30 underline-offset-2 transition hover:decoration-[#18181b]"
            >
              {content}
            </a>
          );
        }
        case "image": {
          const imgToken = token as Tokens.Image;
          if (!isSafeImageSrc(imgToken.href)) {
            return (
              <span key={key} className="text-xs text-[#71717a]">
                {imgToken.text || imgToken.title || "图片"}
              </span>
            );
          }
          const title = imgToken.title || imgToken.text || "文档图片";
          return (
            <button
              key={key}
              type="button"
              onClick={() =>
                onPreviewImage({
                  src: imgToken.href,
                  title,
                  token: imgToken.raw,
                })
              }
              className="my-2 inline-block overflow-hidden rounded-xl border border-black/[0.08] bg-white/80 p-1.5 transition hover:border-black/[0.2]"
              title={`点击查看大图：${title}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imgToken.href}
                alt={imgToken.text || title}
                className="max-h-72 max-w-full rounded-lg object-contain"
              />
            </button>
          );
        }
        case "html": {
          const htmlToken = token as Tokens.HTML | Tokens.Tag;
          if (BR_TAG_RE.test(htmlToken.text.trim())) {
            return <br key={key} />;
          }
          return (
            <React.Fragment key={key}>
              {renderTextWithMarkers(htmlToken.text, key, compact)}
            </React.Fragment>
          );
        }
        default: {
          const fallback = "text" in token && typeof token.text === "string" ? token.text : token.raw;
          return (
            <React.Fragment key={key}>
              {renderTextWithMarkers(fallback, key, compact)}
            </React.Fragment>
          );
        }
      }
    });
  }

  function renderHeading(token: Tokens.Heading, key: string): React.ReactNode {
    const content = renderInlineTokens(token.tokens, key);
    switch (token.depth) {
      case 1:
        return (
          <h1
            key={key}
            className="mb-4 mt-2 border-b border-black/[0.09] pb-3 text-[22px] font-bold tracking-tight text-[#18181b]"
          >
            {content}
          </h1>
        );
      case 2:
        return (
          <h2
            key={key}
            className="mb-3 mt-7 border-b border-black/[0.06] pb-2 text-[17px] font-bold tracking-tight text-[#18181b]"
          >
            {content}
          </h2>
        );
      case 3:
        return (
          <h3 key={key} className="mb-2 mt-5 text-[15px] font-semibold text-[#18181b]">
            {content}
          </h3>
        );
      case 4:
        return (
          <h4 key={key} className="mb-1.5 mt-4 text-[14px] font-semibold text-[#27272a]">
            {content}
          </h4>
        );
      case 5:
        return (
          <h5 key={key} className="mb-1 mt-3 text-[13.5px] font-semibold text-[#3f3f46]">
            {content}
          </h5>
        );
      default:
        return (
          <h6 key={key} className="mb-1 mt-3 text-[13px] font-semibold text-[#52525b]">
            {content}
          </h6>
        );
    }
  }

  function renderList(token: Tokens.List, key: string): React.ReactNode {
    const hasTaskItems = token.items.some((item) => item.task);
    const ListTag = token.ordered ? "ol" : "ul";
    const startAttr =
      token.ordered && typeof token.start === "number" && token.start !== 1
        ? token.start
        : undefined;

    return (
      <ListTag
        key={key}
        start={startAttr}
        className={`my-3 space-y-1.5 text-[14px] leading-7 text-[#27272a] ${
          hasTaskItems
            ? "list-none pl-1"
            : token.ordered
              ? "list-decimal pl-5"
              : "list-disc pl-5"
        }`}
      >
        {token.items.map((item, idx) => {
          const itemKey = `${key}-li-${idx}`;
          const itemContent = item.tokens.map((child, childIdx) => {
            const childKey = `${itemKey}-c-${childIdx}`;
            if (child.type === "text") {
              const textChild = child as Tokens.Text;
              return (
                <React.Fragment key={childKey}>
                  {textChild.tokens?.length
                    ? renderInlineTokens(textChild.tokens, childKey)
                    : renderTextWithMarkers(textChild.text, childKey)}
                </React.Fragment>
              );
            }
            return renderBlockToken(child, childKey);
          });

          if (item.task) {
            return (
              <li key={itemKey} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className={`mt-1.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                    item.checked
                      ? "border-[#18181b] bg-[#18181b] text-white"
                      : "border-black/25 bg-white/80"
                  }`}
                >
                  {item.checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                </span>
                <div className={`min-w-0 flex-1 ${item.checked ? "text-[#71717a] line-through" : ""}`}>
                  {itemContent}
                </div>
              </li>
            );
          }

          return (
            <li key={itemKey} className="pl-0.5 [&>p]:my-1">
              {itemContent}
            </li>
          );
        })}
      </ListTag>
    );
  }

  function renderTable(
    token: Tokens.Table,
    key: string,
    blockIndex?: number
  ): React.ReactNode {
    const tableEditable = canEdit && typeof blockIndex === "number";

    function renderCellContent(
      cell: Tokens.TableCell,
      cellKey: string,
      rowIndex: number,
      colIndex: number
    ) {
      const isEditingCell =
        tableEditable &&
        activeEdit?.kind === "cell" &&
        activeEdit.blockIndex === blockIndex &&
        activeEdit.rowIndex === rowIndex &&
        activeEdit.colIndex === colIndex;

      if (isEditingCell) {
        return (
          <AutoSizeTextarea
            value={activeEdit.value}
            selectAllOnMount={Boolean(activeEdit.selectAll)}
            ariaLabel="编辑表格单元格"
            onChange={(val) =>
              setActiveEdit((prev) =>
                prev && prev.kind === "cell" ? { ...prev, value: val } : prev
              )
            }
            onBlur={() => {
              if (!ignoreBlurRef.current) commitEdit();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                cancelEdit();
              } else if (
                (e.key === "Enter" && !e.shiftKey) ||
                ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s")
              ) {
                e.preventDefault();
                commitEdit();
              }
            }}
            className="w-full min-w-[80px] resize-none overflow-hidden rounded-lg border border-[#18181b]/30 bg-white px-2 py-1 text-[13px] leading-6 font-normal text-[#18181b] shadow-sm focus:outline-none"
          />
        );
      }

      return renderInlineTokens(cell.tokens, cellKey, true);
    }

    return (
      <div
        key={key}
        className="my-4 overflow-x-auto rounded-2xl border border-black/[0.09] bg-white/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
      >
        <table className="w-full border-collapse text-[13px] leading-6">
          <thead className="border-b border-black/[0.08] bg-black/[0.035]">
            <tr>
              {token.header.map((cell, colIdx) => (
                <th
                  key={`${key}-h-${colIdx}`}
                  onClick={(e) => {
                    if (!tableEditable || shouldIgnoreBlockClick(e)) return;
                    startCellEdit(blockIndex, -1, colIdx, cell.text);
                  }}
                  title={tableEditable ? "点击编辑表头" : undefined}
                  className={`px-3.5 py-2.5 font-semibold text-[#18181b] ${getAlignClass(cell.align)} ${
                    tableEditable ? "cursor-text transition-colors hover:bg-black/[0.04]" : ""
                  }`}
                >
                  {renderCellContent(cell, `${key}-h-${colIdx}`, -1, colIdx)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {token.rows.map((row, rowIdx) => (
              <tr
                key={`${key}-r-${rowIdx}`}
                className="border-t border-black/[0.06] transition-colors hover:bg-black/[0.015]"
              >
                {row.map((cell, colIdx) => (
                  <td
                    key={`${key}-r-${rowIdx}-c-${colIdx}`}
                    onClick={(e) => {
                      if (!tableEditable || shouldIgnoreBlockClick(e)) return;
                      startCellEdit(blockIndex, rowIdx, colIdx, cell.text);
                    }}
                    title={tableEditable ? "点击编辑单元格" : undefined}
                    className={`px-3.5 py-2.5 align-top text-[#27272a] ${getAlignClass(cell.align)} ${
                      tableEditable ? "cursor-text transition-colors hover:bg-black/[0.035]" : ""
                    }`}
                  >
                    {renderCellContent(cell, `${key}-r-${rowIdx}-c-${colIdx}`, rowIdx, colIdx)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {tableEditable && (
          <div className="flex items-center justify-between border-t border-black/[0.06] bg-black/[0.015] px-3 py-1.5">
            <button
              type="button"
              onClick={() => handleAddTableRow(blockIndex)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#71717a] transition hover:bg-black/[0.05] hover:text-[#18181b]"
            >
              <Plus className="h-3 w-3" />
              新增一行
            </button>
            <button
              type="button"
              onClick={() => handleDeleteBlock(blockIndex)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#71717a] transition hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3 w-3" />
              删除表格
            </button>
          </div>
        )}
      </div>
    );
  }

  function renderBlockToken(
    token: Token,
    key: string,
    blockIndex?: number
  ): React.ReactNode {
    switch (token.type) {
      case "space":
      case "def":
        return null;
      case "heading":
        return renderHeading(token as Tokens.Heading, key);
      case "paragraph": {
        const paraToken = token as Tokens.Paragraph;
        const standaloneMatch = STANDALONE_MARKER_RE.exec(paraToken.text.trim());
        if (standaloneMatch) {
          return renderMarkerCard(standaloneMatch[1], key);
        }
        const containsMarker = hasImageMarkerInTokens(paraToken.tokens);
        if (containsMarker) {
          return (
            <div key={key} className="my-3 text-[14px] leading-7 text-[#27272a]">
              {renderInlineTokens(paraToken.tokens, key)}
            </div>
          );
        }
        return (
          <p key={key} className="my-3 text-[14px] leading-7 text-[#27272a]">
            {renderInlineTokens(paraToken.tokens, key)}
          </p>
        );
      }
      case "list":
        return renderList(token as Tokens.List, key);
      case "table":
        return renderTable(token as Tokens.Table, key, blockIndex);
      case "blockquote": {
        const bqToken = token as Tokens.Blockquote;
        return (
          <blockquote
            key={key}
            className="my-4 rounded-r-xl border-l-[3px] border-[#18181b]/70 bg-black/[0.03] px-4 py-2.5 text-[13.5px] text-[#3f3f46] [&>p]:my-1.5"
          >
            {bqToken.tokens.map((child, idx) => renderBlockToken(child, `${key}-bq-${idx}`))}
          </blockquote>
        );
      }
      case "hr":
        return <hr key={key} className="my-6 border-0 border-t border-black/[0.08]" />;
      case "code": {
        const codeToken = token as Tokens.Code;
        return (
          <div
            key={key}
            className="my-4 overflow-hidden rounded-2xl border border-black/[0.08] bg-[#18181b]/[0.035]"
          >
            {codeToken.lang && (
              <div className="flex items-center justify-between border-b border-black/[0.06] bg-black/[0.03] px-3.5 py-1.5">
                <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
                  {codeToken.lang}
                </span>
              </div>
            )}
            <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-6 text-[#18181b]">
              <code>{codeToken.text}</code>
            </pre>
          </div>
        );
      }
      case "html": {
        const htmlToken = token as Tokens.HTML;
        const trimmed = htmlToken.text.trim();
        if (!trimmed) return null;
        if (BR_TAG_RE.test(trimmed)) return <br key={key} />;
        return (
          <pre
            key={key}
            className="my-3 overflow-x-auto whitespace-pre-wrap rounded-xl border border-black/[0.07] bg-black/[0.025] px-3.5 py-2 font-mono text-xs text-[#52525b]"
          >
            {trimmed}
          </pre>
        );
      }
      case "text": {
        const textToken = token as Tokens.Text;
        return (
          <p key={key} className="my-3 text-[14px] leading-7 text-[#27272a]">
            {textToken.tokens?.length
              ? renderInlineTokens(textToken.tokens, key)
              : renderTextWithMarkers(textToken.text, key)}
          </p>
        );
      }
      default: {
        if ("tokens" in token && Array.isArray(token.tokens)) {
          return (
            <div key={key}>
              {token.tokens.map((child, idx) => renderBlockToken(child, `${key}-g-${idx}`))}
            </div>
          );
        }
        return null;
      }
    }
  }

  function isBlockInlineEditable(token: Token): boolean {
    if (token.type === "paragraph") {
      const para = token as Tokens.Paragraph;
      return !STANDALONE_MARKER_RE.test(para.text.trim());
    }
    return (
      token.type === "heading" ||
      token.type === "list" ||
      token.type === "blockquote" ||
      token.type === "code" ||
      token.type === "text"
    );
  }

  function renderInsertDivider(afterBlockIndex: number) {
    if (!canEdit) return null;
    const isOpen = openInsertSlot === afterBlockIndex;

    return (
      <div
        className={`group/insert relative flex items-center justify-center transition-all ${
          isOpen ? "my-2 py-1" : "h-3"
        }`}
      >
        <div
          className={`pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-black/[0.09] transition-opacity ${
            isOpen ? "opacity-100" : "opacity-0 group-hover/insert:opacity-100"
          }`}
        />

        {isOpen ? (
          <div className="relative z-10 flex flex-wrap items-center gap-1 rounded-full border border-black/[0.12] bg-white px-2 py-1 shadow-[0_6px_20px_rgba(15,23,42,0.1)]">
            {INSERT_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.kind}
                  type="button"
                  onClick={() => handleInsertBlockAfter(afterBlockIndex, opt.kind)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#18181b] transition hover:bg-black/[0.06]"
                >
                  <Icon className="h-3 w-3 text-[#52525b]" />
                  {opt.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setOpenInsertSlot(null)}
              className="ml-0.5 rounded-full px-2 py-1 text-[11px] text-[#71717a] hover:bg-black/[0.05] hover:text-[#18181b]"
            >
              取消
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpenInsertSlot(afterBlockIndex)}
            title="在此处插入内容"
            aria-label="在此处插入内容"
            className="relative z-10 inline-flex h-5 items-center gap-0.5 rounded-full border border-black/[0.12] bg-white px-2 text-[11px] font-medium text-[#52525b] opacity-0 shadow-sm transition hover:border-black/25 hover:text-[#18181b] focus:opacity-100 group-hover/insert:opacity-100"
          >
            <Plus className="h-3 w-3" />
            <span>插入</span>
          </button>
        )}
      </div>
    );
  }

  if (!markdown.trim()) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-xs text-[#71717a]">
        暂无 PRD 内容
      </div>
    );
  }

  return (
    <article className="mx-auto max-w-[860px] break-words px-1 py-1">
      {blocks.map(({ token }, idx) => {
        const key = `b-${idx}`;
        if (token.type === "space" || token.type === "def") {
          return null;
        }

        const isHighlighted = highlightedBlockIdx === idx;
        const isEditingThisBlock =
          canEdit && activeEdit?.kind === "block" && activeEdit.blockIndex === idx;

        if (isEditingThisBlock) {
          const isHeading = typeof activeEdit.headingDepth === "number";
          return (
            <React.Fragment key={key}>
              <div
                ref={(el) => bindBlockElement(idx, el)}
                className={`my-2 rounded-xl border bg-white p-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.08)] transition ${
                  isHighlighted
                    ? "border-amber-400 ring-2 ring-amber-300/60"
                    : "border-[#18181b]/25"
                }`}
              >
                <AutoSizeTextarea
                  value={activeEdit.value}
                  selectAllOnMount={Boolean(activeEdit.selectAll)}
                  ariaLabel="编辑文档内容"
                  onChange={(val) =>
                    setActiveEdit((prev) =>
                      prev && prev.kind === "block" ? { ...prev, value: val } : prev
                    )
                  }
                  onBlur={() => {
                    if (!ignoreBlurRef.current) commitEdit();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      cancelEdit();
                    } else if (
                      (isHeading && e.key === "Enter" && !e.shiftKey) ||
                      ((e.metaKey || e.ctrlKey) &&
                        (e.key === "Enter" || e.key.toLowerCase() === "s"))
                    ) {
                      e.preventDefault();
                      commitEdit();
                    }
                  }}
                  className={`block w-full resize-none overflow-hidden bg-transparent px-1 py-0.5 leading-relaxed focus:outline-none ${
                    isHeading
                      ? renderHeadingEditorClass(activeEdit.headingDepth)
                      : activeEdit.isCode
                        ? "font-mono text-[13px] text-[#18181b]"
                        : "text-[14px] leading-7 text-[#18181b]"
                  }`}
                />
                <div className="mt-1.5 flex items-center justify-between border-t border-black/[0.06] pt-1.5 text-[11px] text-[#71717a]">
                  <span>
                    {isHeading
                      ? "Enter 或点击空白处保存 · Esc 取消"
                      : "点击空白处或 Cmd+Enter 保存 · Esc 取消"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleDeleteBlock(idx);
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      删除
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        cancelEdit();
                      }}
                      className="rounded-md px-2 py-0.5 text-[#52525b] hover:bg-black/[0.05]"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        commitEdit();
                      }}
                      className="rounded-md bg-[#18181b] px-2.5 py-0.5 font-medium text-white hover:bg-[#27272a]"
                    >
                      完成
                    </button>
                  </div>
                </div>
              </div>
              {renderInsertDivider(idx)}
            </React.Fragment>
          );
        }

        const rendered = renderBlockToken(token, key, idx);
        if (!rendered) return null;

        if (canEdit && isBlockInlineEditable(token)) {
          return (
            <React.Fragment key={key}>
              <div
                ref={(el) => bindBlockElement(idx, el)}
                onClick={(e) => {
                  if (shouldIgnoreBlockClick(e)) return;
                  startBlockEdit(idx);
                }}
                title="点击直接编辑"
                className={`group/block relative -mx-2.5 cursor-text rounded-xl px-2.5 py-0.5 transition-all hover:bg-black/[0.025] hover:ring-1 hover:ring-black/[0.07] ${
                  isHighlighted ? "bg-amber-50/75 ring-2 ring-amber-400/70" : ""
                }`}
              >
                {rendered}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteBlock(idx);
                  }}
                  title="删除该块"
                  aria-label="删除该块"
                  className="absolute top-1.5 right-1.5 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/[0.08] bg-white/95 text-[#71717a] opacity-0 shadow-sm transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover/block:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {renderInsertDivider(idx)}
            </React.Fragment>
          );
        }

        if (canEdit && token.type !== "table") {
          return (
            <React.Fragment key={key}>
              <div
                ref={(el) => bindBlockElement(idx, el)}
                className={`group/block relative rounded-xl transition-all ${
                  isHighlighted ? "bg-amber-50/75 ring-2 ring-amber-400/70" : ""
                }`}
              >
                {rendered}
                <button
                  type="button"
                  onClick={() => handleDeleteBlock(idx)}
                  title="删除该块"
                  aria-label="删除该块"
                  className="absolute top-2 right-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/[0.08] bg-white/95 text-[#71717a] opacity-0 shadow-sm transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover/block:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {renderInsertDivider(idx)}
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={key}>
            <div
              ref={(el) => bindBlockElement(idx, el)}
              className={
                isHighlighted ? "rounded-2xl ring-2 ring-amber-400/75 ring-offset-2" : undefined
              }
            >
              {rendered}
            </div>
            {renderInsertDivider(idx)}
          </React.Fragment>
        );
      })}

      {canEdit && (
        <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-dashed border-black/[0.09] pt-4 text-xs text-[#71717a]">
          <span className="mr-1 inline-flex items-center gap-1 font-medium text-[#52525b]">
            <Plus className="h-3.5 w-3.5" />
            文末添加：
          </span>
          {INSERT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.kind}
                type="button"
                onClick={() => handleInsertBlockAfter(blocks.length - 1, opt.kind)}
                className="inline-flex items-center gap-1 rounded-lg border border-black/[0.08] bg-white/80 px-2.5 py-1 text-xs font-medium text-[#27272a] transition hover:border-black/20 hover:bg-white hover:text-[#18181b]"
              >
                <Icon className="h-3.5 w-3.5 text-[#52525b]" />
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}
