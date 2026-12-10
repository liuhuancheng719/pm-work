import type { JSONContent } from "@tiptap/react";
import { Marked, type Tokens } from "marked";

const imageMarker = /\{\{\s*IMAGE\s*:\s*([^\s{}]+)\s*\}\}/;
const markerAtStart = new RegExp(`^(?:\`(${imageMarker.source})\`|(${imageMarker.source}))`);
const alignments = ["left", "center", "right", "justify"] as const;
type Alignment = (typeof alignments)[number];

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);

export function isPrdLink(value: string): boolean {
  const href = value.trim();
  return /^(?:https?:\/\/|mailto:|[\/#])/i.test(href) && !/[\u0000-\u0020\u007f]/.test(href);
}

export function isPrdImage(value: string): boolean {
  return /^data:image\//i.test(value) || isPrdLink(value);
}

function alignment(value: unknown): Alignment | undefined {
  return alignments.find((entry) => entry === value);
}

function color(value: unknown): string {
  if (typeof value !== "string") return "";
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) {
    return value.length === 4 ? value.replace(/[0-9a-f]/gi, (ch) => ch.repeat(2)) : value;
  }
  const rgb = /^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/i.exec(value);
  if (!rgb) return "";
  return `#${rgb.slice(1).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0")).join("")}`;
}

function fontSize(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,3}px$/.test(value)) return "";
  const size = Number.parseInt(value, 10);
  return size >= 8 && size <= 96 ? value : "";
}

export function readPrdInlineTag(raw: string) {
  const match = /^<(\/?)(span|mark|u|strong|b|em|i|s|del|code|br)\b([^<>]*)>$/i.exec(raw.trim());
  if (!match) return null;
  const [, closing, name, attrs] = match;
  const tag = name.toLowerCase();
  const style = /\sstyle=(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
  const declarations = new Map(
    (style?.[1] ?? style?.[2] ?? "").split(";").map((declaration) => {
      const [key, value] = declaration.split(":");
      return [key.trim().toLowerCase(), value?.trim()];
    })
  );
  return {
    tag,
    closing: Boolean(closing),
    align: tag === "span" ? alignment(/\sdata-prd-align="([^"]*)"/.exec(attrs)?.[1]) : undefined,
    color: tag === "span" ? color(declarations.get("color")) : "",
    fontSize: tag === "span" ? fontSize(declarations.get("font-size")) : "",
    background: tag === "mark" ? color(declarations.get("background-color")) : "",
  };
}

export function prdBlockAlignment(tokens: Tokens.Paragraph["tokens"]): Alignment | undefined {
  const opening = tokens.find((token) => token.type === "html");
  return opening && readPrdInlineTag(opening.raw)?.align || undefined;
}

function textStyles(foreground: string, size: string, background = "") {
  return [
    foreground && `color:${foreground}`,
    size && `font-size:${size}`,
    background && `background-color:${background}`,
  ].filter(Boolean).join(";");
}

function htmlBlock(tag: string, html: string, align?: Alignment): string {
  return `<${tag}${align ? ` style="text-align:${align}"` : ""}>${html}</${tag}>`;
}

const marked = new Marked({
  gfm: true,
  extensions: [{
    name: "prdImageMarker",
    level: "inline",
    start: (source) => source.search(imageMarker),
    tokenizer(source) {
      const match = markerAtStart.exec(source);
      if (match) return { type: "prdImageMarker", raw: match[0], id: match[2] ?? match[4] };
    },
    renderer: (token) => `<span data-prd-marker="${escapeHtml(token.id)}"></span>`,
  }],
  renderer: {
    html({ text }) {
      const parsed = readPrdInlineTag(text);
      if (!parsed) return escapeHtml(text);
      const { tag, closing, color: foreground, fontSize: size, background } = parsed;
      if (closing) return `</${tag}>`;
      const style = textStyles(foreground, size, background);
      return `<${tag}${style ? ` style="${style}"` : ""}>`;
    },
    paragraph({ tokens }) {
      return htmlBlock("p", this.parser.parseInline(tokens), prdBlockAlignment(tokens));
    },
    heading({ depth, tokens }) {
      return htmlBlock(`h${depth}`, this.parser.parseInline(tokens), prdBlockAlignment(tokens));
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      return isPrdLink(href)
        ? `<a href="${escapeHtml(href)}"${title ? ` title="${escapeHtml(title)}"` : ""}>${text}</a>`
        : text;
    },
    image({ href, title, text }) {
      const marker = imageMarker.exec(href);
      if (marker?.[0] === href) return `<span data-prd-marker="${escapeHtml(marker[1])}"></span>`;
      if (!isPrdImage(href)) return escapeHtml(text);
      return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ""}>`;
    },
    codespan({ text }) {
      const marker = imageMarker.exec(text);
      return marker?.[0] === text ? `<span data-prd-marker="${escapeHtml(marker[1])}"></span>` : false;
    },
    list({ ordered, start, items }) {
      // GFM can mix checkboxes and ordinary bullets in one list; the editor uses separate lists.
      let html = "";
      let previousTask: boolean | undefined;
      let listTag = "";
      for (const [index, item] of items.entries()) {
        if (previousTask !== item.task) {
          if (listTag) html += `</${listTag}>`;
          listTag = ordered && !item.task ? "ol" : "ul";
          const attrs = item.task ? ' data-type="taskList"' : ordered ? ` start="${Number(start) + index}"` : "";
          html += `<${listTag}${attrs}>`;
          previousTask = item.task;
        }
        const attrs = item.task ? ` data-type="taskItem" data-checked="${Boolean(item.checked)}"` : "";
        html += `<li${attrs}>${this.parser.parse(item.tokens, true) || "<p></p>"}</li>`;
      }
      return listTag ? html + `</${listTag}>` : html;
    },
    tablecell({ header, tokens, align }) {
      const tag = header ? "th" : "td";
      return `<${tag}>${htmlBlock("p", this.parser.parseInline(tokens), prdBlockAlignment(tokens) ?? alignment(align))}</${tag}>`;
    },
  },
});

export function markdownToPrdHtml(markdown: string): string {
  return marked.parse(markdown, { async: false });
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_~\[\]<>|&{}]/g, "\\$&")
    .replace(/^(\s*)([#>+-]|\d{1,9}[.)])(?=\s|$)/gm, (_, space: string, start: string) =>
      space + (start.length > 1 ? start.replace(/[.)]/, "\\$&") : `\\${start}`));
}

function fenceFor(text: string, minimum = 1): string {
  const longest = (text.match(/`+/g) ?? []).reduce((size, run) => Math.max(size, run.length + 1), minimum);
  return "`".repeat(longest);
}

function imageMarkdown(node: JSONContent): string {
  if (node.attrs?.markerId) return `{{IMAGE:${node.attrs.markerId}}}`;
  return `![${escapeMarkdown(node.attrs?.alt ?? "")}](${linkDestination(node.attrs?.src ?? "", node.attrs?.title)})`;
}

function linkDestination(href: string, title?: string): string {
  const destination = `<${href.replace(/\\/g, "%5C").replace(/</g, "%3C").replace(/>/g, "%3E")}>`;
  return title ? `${destination} "${title.replace(/[\\"]/g, "\\$&")}"` : destination;
}

function sameMark(mark: NonNullable<JSONContent["marks"]>[number], other: typeof mark | undefined) {
  return mark.type === other?.type && JSON.stringify(mark.attrs) === JSON.stringify(other.attrs);
}

function inlineMarkdown(
  nodes: JSONContent[],
  table = false,
  depth = 0,
): string {
  let output = "";
  for (let index = 0; index < nodes.length;) {
    const node = nodes[index];
    const mark = node.type === "text" ? node.marks?.[depth] : undefined;
    if (!mark) {
      if (node.type === "hardBreak") output += table ? "<br>" : "  \n";
      else if (node.type === "prdImage") output += imageMarkdown(node);
      else output += escapeMarkdown(node.text ?? "");
      index += 1;
      continue;
    }

    let end = index + 1;
    while (end < nodes.length && nodes[end].type === "text" && sameMark(mark, nodes[end].marks?.[depth])) end += 1;
    const group = nodes.slice(index, end);
    const text = group.map((part) => part.text).join("");
    const content = inlineMarkdown(group, table, depth + 1);
    if (mark.type === "code") {
      const fence = fenceFor(text);
      const pad = /^[ `]|[ `]$/.test(text) && /[^ ]/.test(text) ? " " : "";
      output += `${fence}${pad}${table ? text.replace(/\|/g, "\\|") : text}${pad}${fence}`;
    } else if (mark.type === "link") {
      output += `[${content}](${linkDestination(mark.attrs?.href ?? "", mark.attrs?.title)})`;
    } else if (mark.type === "textStyle") {
      const style = textStyles(color(mark.attrs?.color), fontSize(mark.attrs?.fontSize));
      output += style ? `<span style="${style}">${content}</span>` : content;
    } else if (mark.type === "highlight") {
      const background = color(mark.attrs?.color);
      output += `<mark${background ? ` style="background-color:${background}"` : ""}>${content}</mark>`;
    } else {
      const tags: Record<string, [string, string]> = {
        bold: ["**", "strong"], italic: ["*", "em"], strike: ["~~", "del"], underline: ["", "u"],
      };
      const [delimiter, tag] = tags[mark.type] ?? ["", ""];
      const previous = nodes[index - 1]?.text?.at(-1) ?? "";
      const next = nodes[end]?.text?.[0] ?? "";
      const punctuation = /[\p{P}\p{S}]/u;
      const needsHtml = !delimiter || /^\s|\s$/.test(text) ||
        (punctuation.test(text[0] ?? "") && /[\p{L}\p{N}]/u.test(previous)) ||
        (punctuation.test(text.at(-1) ?? "") && /[\p{L}\p{N}]/u.test(next)) ||
        (delimiter.startsWith("*") && (output.endsWith("*") || content.startsWith("*") !== content.endsWith("*")));
      output += needsHtml && tag ? `<${tag}>${content}</${tag}>` : `${delimiter}${content}${delimiter}`;
    }
    index = end;
  }
  return output;
}

function alignedMarkdown(text: string, align: unknown): string {
  const value = alignment(align);
  return value ? `<span data-prd-align="${value}">${text}</span>` : text;
}

function paragraphMarkdown(node: JSONContent): string {
  const content = node.content ?? [];
  const blocks: string[] = [];
  let start = 0;
  for (const [index, child] of content.entries()) {
    if (child.type !== "prdImage" || !child.attrs?.markerId) continue;
    if (index > start) blocks.push(alignedMarkdown(inlineMarkdown(content.slice(start, index)), node.attrs?.textAlign));
    blocks.push(imageMarkdown(child));
    start = index + 1;
  }
  if (start < content.length) blocks.push(alignedMarkdown(inlineMarkdown(content.slice(start)), node.attrs?.textAlign));
  return blocks.join("\n\n");
}

function tableMarkdown(rows: JSONContent[]): string {
  const header = rows[0]?.content ?? [];
  const aligns = header.map((cell) => alignment(cell.content?.[0]?.attrs?.textAlign));
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const renderRow = (row: JSONContent) => line(header.map((_, index) =>
    (row.content?.[index]?.content ?? []).map((block) => {
      const text = inlineMarkdown(block.content ?? [], true);
      const align = alignment(block.attrs?.textAlign);
      return align === aligns[index] ? text : alignedMarkdown(text, align);
    }).join("<br><br>")));
  const rules = aligns.map((align) => align === "center" ? ":---:" : align === "right" ? "---:" : align === "left" ? ":---" : "---");
  return rows.length ? [renderRow(rows[0]), line(rules), ...rows.slice(1).map(renderRow)].join("\n") : "";
}

function listMarkdown(node: JSONContent): string {
  return (node.content ?? []).map((item, index) => {
    const bullet = node.type === "orderedList" ? `${(node.attrs?.start ?? 1) + index}. ` : "- ";
    const checkbox = node.type === "taskList" ? (item.attrs?.checked ? "[x] " : "[ ] ") : "";
    const [first, ...rest] = item.content ?? [];
    const indent = " ".repeat(bullet.length);
    const head = `${bullet}${checkbox}${first ? blockMarkdown(first).replace(/\n(?=.)/g, `\n${indent}`) : ""}`;
    return rest.reduce((result, child) => {
      const nested = Boolean(child.type?.endsWith("List"));
      return `${result}${nested ? "\n" : "\n\n"}${blockMarkdown(child).replace(/^(?=.)/gm, indent)}`;
    }, head);
  }).join("\n");
}

function blockMarkdown(node: JSONContent): string {
  const content = node.content ?? [];
  switch (node.type) {
    case "doc": return content.map(blockMarkdown).filter(Boolean).join("\n\n");
    case "paragraph": return paragraphMarkdown(node);
    case "heading": return `${"#".repeat(node.attrs?.level ?? 1)} ${alignedMarkdown(inlineMarkdown(content), node.attrs?.textAlign)}`;
    case "bulletList":
    case "orderedList":
    case "taskList": return listMarkdown(node);
    case "blockquote": return content.map(blockMarkdown).join("\n\n").split("\n")
      .map((line) => line ? `> ${line}` : ">").join("\n");
    case "codeBlock": {
      const text = content.map((child) => child.text ?? "").join("");
      const language = (node.attrs?.language ?? "").replace(/[^\w.+-]/g, "");
      const fence = fenceFor(text, 3);
      return `${fence}${language}\n${text}\n${fence}`;
    }
    case "horizontalRule": return "---";
    case "table": return tableMarkdown(content);
    default: return inlineMarkdown(content);
  }
}

export function prdDocumentToMarkdown(doc: JSONContent): string {
  return blockMarkdown(doc);
}
