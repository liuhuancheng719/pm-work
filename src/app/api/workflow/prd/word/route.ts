import { NextResponse } from "next/server";
import { logError, withApiLogging } from "@/lib/logger";
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  HighlightColor,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  VerticalAlignTable,
  WidthType,
  type INumberingOptions,
  type IRunOptions,
  type ParagraphChild,
} from "docx";
import { Lexer, lexer, type MarkedToken, type Token } from "marked";
import sharp from "sharp";
import {
  decodeSingleDataUrlImage,
  decodeWorkflowScreenshots,
} from "@/lib/workflow-screenshots";
import {
  ensureInlineImagePlaceholders,
  type InlineAssetHint,
} from "@/lib/prd-inline-images";
import { prdBlockAlignment, readPrdInlineTag } from "@/lib/prd-editor-markdown";
import {
  MAX_PROTOTYPE_IMAGE_BYTES,
  MAX_PROTOTYPE_IMAGES,
  MAX_PROTOTYPE_TOTAL_BYTES,
  PROTOTYPE_IMAGE_TYPES,
} from "@/lib/prototype-images";

const headings = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
] as const;

type AssetGroup = "业务流程图" | "参考截图" | "交互原型截图" | "补充截图";

interface PreparedWordAsset {
  id: string;
  group: AssetGroup;
  caption: string;
  notes: string[];
  data: Buffer;
  width: number;
  height: number;
  used: boolean;
}

const IMAGE_MARKER_LINE =
  /^[ \t]*(?:!\[[^\]]*\]\()?(?:\*{1,2}|`)?\{\{\s*IMAGE\s*:\s*([a-zA-Z0-9_-]+)\s*\}\}(?:\*{1,2}|`)?\)?[ \t]*$/;
const INLINE_IMAGE_MARKER =
  /(?:!\[[^\]]*\]\()?(?:\*{1,2}|`)?\{\{\s*IMAGE\s*:\s*([a-zA-Z0-9_-]+)\s*\}\}(?:\*{1,2}|`)?\)?/g;

/**
 * Isolate {{IMAGE:xxx}} tokens outside fenced code blocks so marked always
 * parses each placeholder as its own paragraph even when adjacent to text or inline.
 */
function normalizeImagePlaceholders(markdown: string): string {
  const parts = markdown.split(/(```[\s\S]*?```)/g);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part; // keep fenced code blocks untouched
      return part
        .split(/\r?\n/)
        .map((line) => {
          const whole = line.match(IMAGE_MARKER_LINE);
          if (whole) return `\n\n{{IMAGE:${whole[1]}}}\n\n`;
          if (/\{\{\s*IMAGE\s*:/.test(line) && !/^\s*\|/.test(line)) {
            return line.replace(INLINE_IMAGE_MARKER, "\n\n{{IMAGE:$1}}\n\n");
          }
          return line;
        })
        .join("\n");
    })
    .join("");
}

function buildAssetParagraphs(asset: PreparedWordAsset): Paragraph[] {
  return [
    new Paragraph({
      text: asset.caption,
      style: "Caption",
      alignment: AlignmentType.CENTER,
      keepNext: true,
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: asset.notes.length > 0,
      spacing: { after: asset.notes.length > 0 ? 80 : 160 },
      children: [
        new ImageRun({
          type: "png",
          data: asset.data,
          altText: {
            title: asset.caption,
            description: asset.caption,
            name: asset.caption,
          },
          transformation: {
            width: asset.width,
            height: asset.height,
          },
        }),
      ],
    }),
    ...asset.notes.map(
      (text) =>
        new Paragraph({
          children: [new TextRun({ text, size: 20, color: "555B66" })],
          spacing: { after: 120 },
        })
    ),
  ];
}

const inlineHtmlStyles: Record<string, IRunOptions> = {
  u: { underline: { type: UnderlineType.SINGLE } },
  strong: { bold: true },
  b: { bold: true },
  em: { italics: true },
  i: { italics: true },
  s: { strike: true },
  del: { strike: true },
  code: { font: "Consolas" },
};

function wordAlignment(value?: string | null) {
  if (value === "justify") return AlignmentType.JUSTIFIED;
  if (value === "left" || value === "center" || value === "right") return value;
}

function inline(tokens: Token[], baseStyle: IRunOptions = {}): ParagraphChild[] {
  const htmlStyles: { tag: string; style: IRunOptions }[] = [];
  return tokens.flatMap<ParagraphChild>((value) => {
    const token = value as MarkedToken;
    const style = htmlStyles.at(-1)?.style ?? baseStyle;
    switch (token.type) {
      case "html": {
        const tag = readPrdInlineTag(token.raw);
        if (!tag) return [new TextRun({ ...style, text: token.raw })];
        if (tag.closing) {
          const index = htmlStyles.findLastIndex((entry) => entry.tag === tag.tag);
          if (index >= 0) htmlStyles.length = index;
        } else if (tag.tag === "br") {
          return [new TextRun({ break: 1 })];
        } else {
          const nextStyle: IRunOptions = {
            ...style,
            ...inlineHtmlStyles[tag.tag],
            ...(tag.color && { color: tag.color.slice(1) }),
            ...(tag.fontSize && { size: Math.round(Number.parseInt(tag.fontSize, 10) * 1.5) }),
            ...(tag.tag === "mark" && (tag.background
              ? { shading: { type: ShadingType.CLEAR, fill: tag.background.slice(1) } }
              : { highlight: HighlightColor.YELLOW })),
          };
          htmlStyles.push({ tag: tag.tag, style: nextStyle });
        }
        return [];
      }
      case "strong":
        return inline(token.tokens ?? [], { ...style, bold: true });
      case "em":
        return inline(token.tokens ?? [], { ...style, italics: true });
      case "del":
        return inline(token.tokens ?? [], { ...style, strike: true });
      case "codespan":
        return [new TextRun({ ...style, font: "Consolas", text: token.text })];
      case "br":
        return [new TextRun({ break: 1 })];
      case "link":
        return /^https?:\/\/|^mailto:/i.test(token.href)
          ? [
              new ExternalHyperlink({
                link: token.href,
                children: inline(token.tokens ?? [], { ...style, style: "Hyperlink" }),
              }),
            ]
          : inline(token.tokens ?? [], style);
      case "text":
        return token.tokens?.length
          ? inline(token.tokens, style)
          : [new TextRun({ ...style, text: token.text })];
      case "escape":
        return [new TextRun({ ...style, text: token.text })];
      case "image":
        return [new TextRun({ ...style, text: token.text || token.href })];
      default:
        return [new TextRun({ ...style, text: token.raw })];
    }
  });
}

function markdownBlocks(
  markdown: string,
  assets: Map<string, PreparedWordAsset>
) {
  const numbering: INumberingOptions["config"][number][] = [];
  let firstBlock = true;

  function render(tokens: Token[], depth = 0): (Paragraph | Table)[] {
    const blocks: (Paragraph | Table)[] = [];
    for (const value of tokens) {
      const block = value as MarkedToken;
      const isFirst = firstBlock;
      if (block.type !== "space" && block.type !== "def") firstBlock = false;
      switch (block.type) {
        case "space":
        case "def":
          break;
        case "heading":
          blocks.push(
            new Paragraph({
              heading:
                isFirst && block.depth === 1
                  ? HeadingLevel.TITLE
                  : headings[block.depth - 1],
              alignment: wordAlignment(prdBlockAlignment(block.tokens)),
              children: inline(block.tokens),
            })
          );
          break;
        case "table": {
          const border = { style: BorderStyle.SINGLE, size: 4, color: "D9D9D9" };
          blocks.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: {
                top: border,
                bottom: border,
                left: border,
                right: border,
                insideHorizontal: border,
                insideVertical: border,
              },
              margins: { top: 90, bottom: 90, left: 120, right: 120 },
              rows: [block.header, ...block.rows].map(
                (row, index) =>
                  new TableRow({
                    tableHeader: index === 0,
                    children: row.map(
                      (cell) =>
                        new TableCell({
                          verticalAlign: VerticalAlignTable.CENTER,
                          shading: index === 0 ? { fill: "F1F3F5" } : undefined,
                          children: [
                            new Paragraph({
                              alignment: wordAlignment(prdBlockAlignment(cell.tokens) ?? cell.align)
                                ?? AlignmentType.LEFT,
                              children: inline(
                                cell.tokens,
                                index === 0 ? { bold: true } : {}
                              ),
                              spacing: { after: 0 },
                            }),
                          ],
                        })
                    ),
                  })
              ),
            })
          );
          blocks.push(new Paragraph({ spacing: { after: 100 }, children: [] }));
          break;
        }
        case "list": {
          const level = Math.min(depth, 8);
          const reference = `list-${numbering.length}`;
          if (block.ordered) {
            numbering.push({
              reference,
              levels: [
                {
                  level: 0,
                  format: LevelFormat.DECIMAL,
                  text: "%1.",
                  start: Number(block.start) || 1,
                  style: {
                    paragraph: {
                      indent: { left: (level + 1) * 360, hanging: 240 },
                    },
                  },
                },
              ],
            });
          }
          for (const item of block.items) {
            const [first, ...rest] = item.tokens;
            const firstTokens =
              first && (first.type === "text" || first.type === "paragraph")
                ? first.tokens ?? [first]
                : undefined;
            const text = firstTokens ? inline(firstTokens) : [new TextRun(item.text)];
            blocks.push(
              new Paragraph({
                children: item.task
                  ? [new TextRun(item.checked ? "☑ " : "☐ "), ...text]
                  : text,
                alignment: wordAlignment(prdBlockAlignment(firstTokens ?? [])),
                numbering: block.ordered ? { reference, level: 0 } : undefined,
                bullet: block.ordered ? undefined : { level },
              })
            );
            blocks.push(...render(rest, depth + 1));
          }
          break;
        }
        case "blockquote":
          blocks.push(...render(block.tokens, depth + 1));
          break;
        case "hr":
          blocks.push(new Paragraph({ thematicBreak: true }));
          break;
        case "code": {
          const flowchartAsset = assets.get("flowchart");
          if (
            /^mermaid$/i.test(block.lang?.trim() || "") &&
            flowchartAsset &&
            !flowchartAsset.used
          ) {
            flowchartAsset.used = true;
            blocks.push(...buildAssetParagraphs(flowchartAsset));
            break;
          }
          for (const line of block.text.split("\n")) {
            blocks.push(
              new Paragraph({
                children: [new TextRun({ text: line, font: "Consolas", size: 19 })],
                spacing: { after: 0 },
              })
            );
          }
          break;
        }
        case "text":
        case "paragraph": {
          const marker = block.raw.trim().match(/^\{\{IMAGE:([a-zA-Z0-9_-]+)\}\}$/);
          if (marker) {
            const asset = assets.get(marker[1]);
            if (asset) {
              asset.used = true;
              blocks.push(...buildAssetParagraphs(asset));
            }
            break;
          }
          const tokens = block.tokens ?? [block];
          blocks.push(new Paragraph({
            alignment: wordAlignment(prdBlockAlignment(tokens)),
            children: inline(tokens),
          }));
          break;
        }
        case "html": {
          const pattern = /<p\b([^<>]*)>([\s\S]*?)<\/p\s*>/gi;
          const paragraphs = [...block.raw.matchAll(pattern)];
          if (!paragraphs.length || block.raw.replace(pattern, "").trim()) {
            blocks.push(new Paragraph({ text: block.raw.trim() }));
            break;
          }
          for (const [, attrs, text] of paragraphs) {
            const style = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
            const align = /(?:^|;)\s*text-align\s*:\s*(left|center|right|justify)\s*(?:;|$)/i
              .exec(style?.[1] ?? style?.[2] ?? "")?.[1].toLowerCase();
            blocks.push(new Paragraph({
              alignment: wordAlignment(align),
              children: inline(Lexer.lexInline(text, { gfm: true })),
            }));
          }
          break;
        }
        default:
          blocks.push(new Paragraph({ text: block.raw.trim() }));
      }
    }
    return blocks;
  }

  const normalized = normalizeImagePlaceholders(markdown);
  return { children: render(lexer(normalized, { gfm: true })), numbering };
}

function figureNotes(text: string) {
  const shared: string[] = [];
  const byFigure = new Map<number, string[]>();
  let figures: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const note = line.trim();
    if (!note) continue;
    const match = note.match(
      /^(?:[-*]\s+)?((?:图\s*\d+)(?:\s*(?:[、,&＆，/和及与]|以及)\s*(?:图\s*)?\d+)*)\s*[：:]\s*(.*)$/
    );
    if (match) {
      figures = Array.from(
        new Set(Array.from(match[1].matchAll(/\d+/g), ([number]) => Number(number)))
      );
    }
    const content = match ? match[2].trim() : note;
    if (!content) continue;
    if (!figures.length) shared.push(content);
    for (const figure of figures) {
      const notes = byFigure.get(figure) ?? [];
      notes.push(content);
      byFigure.set(figure, notes);
    }
  }
  return { shared, byFigure };
}

async function prepareImageAsset(
  id: string,
  group: AssetGroup,
  caption: string,
  content: Buffer,
  notes: string[],
  maxWidth = 580,
  maxHeight = 660
): Promise<PreparedWordAsset | null> {
  const scaled = await sharp(content, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 1600, height: 2000, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true })
    .catch(() => null);
  if (!scaled) return null;
  const { data, info } = scaled;
  const scale = Math.min(1, maxWidth / info.width, maxHeight / info.height);
  return {
    id,
    group,
    caption,
    notes,
    data,
    width: Math.max(1, Math.round(info.width * scale)),
    height: Math.max(1, Math.round(info.height * scale)),
    used: false,
  };
}

export const POST = withApiLogging("workflow/prd-word", async (req: Request) => {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
    return NextResponse.json({ error: "请求必须使用表单格式" }, { status: 415 });
  }

  try {
    const form = await req.formData();
    const title = String(form.get("title") || "需求 PRD");
    const markdown = form.get("markdown");
    const flowchartImageInput = form.get("flowchartImage");
    const images = form.getAll("screenshots");
    const uploadedNotes = form.getAll("screenshotNotes");
    const referenceInput = form.get("referenceScreenshots");
    const prototypeCapturesInput = form.get("prototypeCaptures");

    if (typeof markdown !== "string" || !markdown.trim()) {
      return NextResponse.json({ error: "请先确认 Markdown 正文" }, { status: 400 });
    }

    let referenceData = [];
    if (referenceInput !== null) {
      try {
        if (typeof referenceInput !== "string") throw new Error();
        referenceData = JSON.parse(referenceInput);
      } catch {
        return NextResponse.json({ error: "参考截图数据无效" }, { status: 400 });
      }
    }
    const { images: references, error: refError } = decodeWorkflowScreenshots(referenceData);
    if (!references) return NextResponse.json({ error: refError }, { status: 400 });

    let rawProtoCaptures: { id?: string; title?: string; note?: string; dataUrl?: string }[] = [];
    if (prototypeCapturesInput !== null) {
      try {
        if (typeof prototypeCapturesInput !== "string") throw new Error();
        const parsed = JSON.parse(prototypeCapturesInput);
        if (!Array.isArray(parsed)) throw new Error();
        rawProtoCaptures = parsed.slice(0, MAX_PROTOTYPE_IMAGES);
      } catch {
        return NextResponse.json({ error: "原型自动截图数据无效" }, { status: 400 });
      }
    }

    if (
      images.length > MAX_PROTOTYPE_IMAGES ||
      images.some(
        (image) =>
          typeof image === "string" ||
          !Object.hasOwn(PROTOTYPE_IMAGE_TYPES, image.type) ||
          image.size < 1 ||
          image.size > MAX_PROTOTYPE_IMAGE_BYTES
      ) ||
      images.reduce(
        (size, image) => size + (typeof image === "string" ? 0 : image.size),
        0
      ) > MAX_PROTOTYPE_TOTAL_BYTES
    ) {
      return NextResponse.json(
        { error: "最多导入 10 张 PNG、JPG 或 WebP 截图，单张最多 8 MB，总计最多 24 MB" },
        { status: 400 }
      );
    }

    const assetMap = new Map<string, PreparedWordAsset>();

    // Decode and validate all image inputs before parallel sharp conversion
    let flowchartDecoded: Buffer | null = null;
    if (typeof flowchartImageInput === "string" && flowchartImageInput.trim()) {
      const { image: decoded, error: flowErr } = decodeSingleDataUrlImage(
        flowchartImageInput,
        "业务流程图"
      );
      if (flowErr || !decoded) {
        return NextResponse.json({ error: flowErr || "无法读取业务流程图" }, { status: 400 });
      }
      flowchartDecoded = decoded.content;
    }

    const { shared: sharedRefNotes, byFigure } = figureNotes(
      String(form.get("referenceNotes") ?? "")
    );

    const protoEntries: {
      id: string;
      title: string;
      notes: string[];
      content: Buffer;
    }[] = [];
    for (let i = 0; i < rawProtoCaptures.length; i++) {
      const cap = rawProtoCaptures[i];
      if (
        !cap ||
        typeof cap.id !== "string" ||
        !/^[a-zA-Z0-9_-]+$/.test(cap.id) ||
        typeof cap.dataUrl !== "string"
      ) {
        continue;
      }
      const { image: decoded, error: capErr } = decodeSingleDataUrlImage(
        cap.dataUrl,
        `原型图 ${i + 1}`
      );
      if (capErr || !decoded) {
        return NextResponse.json(
          { error: capErr || `无法读取原型图 ${i + 1}` },
          { status: 400 }
        );
      }
      const capTitle = cap.title?.trim() || `交互原型 ${i + 1}`;
      const capNotes =
        typeof cap.note === "string"
          ? cap.note
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
          : [];
      protoEntries.push({
        id: cap.id,
        title: `原型图 ${i + 1}  ${capTitle}`,
        notes: capNotes,
        content: decoded.content,
      });
    }

    const [flowchartAsset, refAssets, protoAssets, extraAssets] = await Promise.all([
      flowchartDecoded
        ? prepareImageAsset(
            "flowchart",
            "业务流程图",
            "图：业务流程图",
            flowchartDecoded,
            [],
            580,
            700
          )
        : Promise.resolve(null),
      Promise.all(
        references.map(async (ref) => ({
          name: ref.name,
          prepared: await prepareImageAsset(
            `ref-${ref.figure}`,
            "参考截图",
            `图 ${ref.figure}  ${ref.name}`,
            ref.content,
            byFigure.get(ref.figure) ?? []
          ),
        }))
      ),
      Promise.all(
        protoEntries.map((entry) =>
          prepareImageAsset(
            entry.id,
            "交互原型截图",
            entry.title,
            entry.content,
            entry.notes
          )
        )
      ),
      Promise.all(
        images.map(async (image, i) => {
          const file = image as File;
          const buf = Buffer.from(await file.arrayBuffer());
          const rawNote = uploadedNotes[i];
          const notes =
            typeof rawNote === "string"
              ? rawNote
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .filter(Boolean)
              : [];
          return {
            name: file.name,
            prepared: await prepareImageAsset(
              `extra-${i + 1}`,
              "补充截图",
              `补充图 ${i + 1}  ${file.name}`,
              buf,
              notes
            ),
          };
        })
      ),
    ]);

    if (flowchartAsset) {
      assetMap.set(flowchartAsset.id, flowchartAsset);
    }
    for (const item of refAssets) {
      if (!item.prepared) {
        return NextResponse.json({ error: `无法读取参考截图「${item.name}」` }, { status: 400 });
      }
      assetMap.set(item.prepared.id, item.prepared);
    }
    for (const prepared of protoAssets) {
      if (prepared) {
        assetMap.set(prepared.id, prepared);
      }
    }
    for (const item of extraAssets) {
      if (!item.prepared) {
        return NextResponse.json({ error: `无法读取截图「${item.name}」` }, { status: 400 });
      }
      assetMap.set(item.prepared.id, item.prepared);
    }

    // Automatically place any unreferenced assets into their best-matching chapters
    // so images never pile up at the bottom of the Word document
    const placementHints: InlineAssetHint[] = [];
    if (assetMap.has("flowchart")) {
      placementHints.push({ id: "flowchart", kind: "flowchart", title: "业务流程图" });
    }
    for (const ref of references) {
      placementHints.push({
        id: `ref-${ref.figure}`,
        kind: "ref",
        figure: ref.figure,
        title: ref.name,
        note: (byFigure.get(ref.figure) ?? []).join(" "),
      });
    }
    for (const cap of rawProtoCaptures) {
      if (cap?.id && assetMap.has(cap.id)) {
        placementHints.push({
          id: cap.id,
          kind: "proto",
          title: cap.title || "",
          note: cap.note || "",
        });
      }
    }
    const enrichedMarkdown = ensureInlineImagePlaceholders(markdown, placementHints);

    // Convert Markdown with inline placeholder replacement
    const { children, numbering } = markdownBlocks(enrichedMarkdown, assetMap);

    // Append ONLY unused images as fallback appendix so inline-placed images never duplicate
    const groupOrder: AssetGroup[] = [
      "业务流程图",
      "参考截图",
      "交互原型截图",
      "补充截图",
    ];
    for (const group of groupOrder) {
      const remaining = Array.from(assetMap.values()).filter(
        (asset) => asset.group === group && !asset.used
      );
      if (!remaining.length) continue;
      children.push(
        new Paragraph({
          text: group === "参考截图" || group === "交互原型截图" ? `附录：${group}` : group,
          heading: HeadingLevel.HEADING_1,
        })
      );
      if (group === "参考截图" && sharedRefNotes.length) {
        children.push(...sharedRefNotes.map((text) => new Paragraph({ text })));
      }
      for (const asset of remaining) {
        children.push(...buildAssetParagraphs(asset));
      }
    }

    const heading = { run: { color: "000000" }, paragraph: { keepNext: true } };
    const doc = new Document({
      title,
      styles: {
        default: {
          document: {
            run: {
              size: 22,
              font: { ascii: "Aptos", eastAsia: "Microsoft YaHei" },
              color: "20252B",
            },
            paragraph: { spacing: { after: 130, line: 310 } },
          },
          title: {
            run: { color: "000000", size: 38, bold: true },
            paragraph: { keepNext: true, spacing: { after: 220 } },
          },
          heading1: heading,
          heading2: heading,
          heading3: heading,
          heading4: heading,
          heading5: heading,
          heading6: heading,
          caption: {
            run: { size: 19, color: "444444", bold: true },
            paragraph: { spacing: { before: 180, after: 90 } },
          },
        },
      },
      numbering: { config: numbering },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1200, bottom: 1200, left: 1200, right: 1200 },
            },
          },
          children,
        },
      ],
    });

    const file = await Packer.toBuffer(doc);
    const safeDownloadName = `${title.replace(/[\\/:*?"<>|\r\n]+/g, "_").trim() || "PRD"}.docx`;
    return new Response(Uint8Array.from(file), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="prd.docx"; filename*=UTF-8''${encodeURIComponent(safeDownloadName)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    logError("workflow/prd-word", "Word 导出异常", err);
    return NextResponse.json({ error: "Word 导出失败，请重试" }, { status: 500 });
  }
});
