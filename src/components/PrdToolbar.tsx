"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { ChainedCommands, Editor } from "@tiptap/react";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, ChevronDown, ChevronUp,
  Code, Eraser, Heading1, Heading2, Heading3, Highlighter, Image, ImagePlus, Italic,
  Link2, List, ListChecks, ListOrdered, Maximize2, Minimize2, Minus, Plus, Quote, Redo2,
  SquareCode, Strikethrough, Table2, Trash2, Underline, Undo2, WholeWord,
  type LucideIcon,
} from "lucide-react";
import type { AvailableMarker } from "@/types/workbench";
import { isPrdLink } from "@/lib/prd-editor-markdown";
import styles from "./PrdPreview.module.css";

interface InsertCommand {
  id: string;
  label: string;
  keywords: string;
  icon: LucideIcon;
  outsideTable?: boolean;
  slashOnly?: boolean;
  run: (chain: ChainedCommands) => boolean;
}

const insertCommands: InsertCommand[] = [
  { id: "h1", label: "标题 1", keywords: "h1 heading", icon: Heading1, run: (chain) => chain.setHeading({ level: 1 }).run() },
  { id: "h2", label: "标题 2", keywords: "h2 heading", icon: Heading2, run: (chain) => chain.setHeading({ level: 2 }).run() },
  { id: "h3", label: "标题 3", keywords: "h3 heading", icon: Heading3, run: (chain) => chain.setHeading({ level: 3 }).run() },
  { id: "bullet", label: "无序列表", keywords: "bullet list", icon: List, outsideTable: true, slashOnly: true, run: (chain) => chain.toggleBulletList().run() },
  { id: "ordered", label: "有序列表", keywords: "ordered list", icon: ListOrdered, outsideTable: true, slashOnly: true, run: (chain) => chain.toggleOrderedList().run() },
  { id: "task", label: "待办列表", keywords: "task checklist", icon: ListChecks, outsideTable: true, run: (chain) => chain.toggleTaskList().run() },
  { id: "table", label: "表格", keywords: "table", icon: Table2, outsideTable: true, run: (chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "quote", label: "引用", keywords: "quote blockquote", icon: Quote, outsideTable: true, run: (chain) => chain.setBlockquote().run() },
  { id: "code", label: "代码块", keywords: "code block", icon: SquareCode, outsideTable: true, run: (chain) => chain.setCodeBlock().run() },
  { id: "divider", label: "分割线", keywords: "divider hr 分隔线", icon: Minus, outsideTable: true, run: (chain) => chain.setHorizontalRule().run() },
];

export function getInsertCommands(
  markers: AvailableMarker[],
  onPickLocalImage?: () => void
): InsertCommand[] {
  const uploadCommand: InsertCommand[] = onPickLocalImage
    ? [{
        id: "upload-local-image",
        label: "上传本地图片",
        keywords: "上传 图片 本地 配图 image upload photo",
        icon: ImagePlus,
        outsideTable: true,
        run: (chain: ChainedCommands) => {
          chain.run();
          onPickLocalImage();
          return true;
        },
      }]
    : [];
  return [...insertCommands, ...uploadCommand, ...markers.map((marker) => ({
    id: "image-" + marker.id,
    label: marker.label,
    keywords: "图片 配图 image " + marker.id,
    icon: Image,
    outsideTable: true,
    run: (chain: ChainedCommands) => chain.insertContent({
      type: "paragraph",
      content: [{ type: "prdImage", attrs: { markerId: marker.id } }],
    }).run(),
  }))];
}

export function CommandList({
  commands, label, onSelect, className = "", activeIndex, empty, ref,
}: {
  commands: InsertCommand[];
  label: string;
  onSelect: (index: number) => void;
  className?: string;
  activeIndex?: number;
  empty?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  const keyboardList = activeIndex !== undefined;
  return (
    <div ref={ref} className={styles.popup + " " + className}
      role={keyboardList ? "listbox" : "group"} aria-label={label}>
      {commands.map(({ id, label: itemLabel, icon: Icon }, index) => (
        <button key={id} type="button" className={styles.command}
          role={keyboardList ? "option" : undefined}
          aria-selected={keyboardList ? activeIndex === index : undefined}
          tabIndex={keyboardList ? -1 : undefined}
          title={itemLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(index)}>
          <Icon size={15} aria-hidden="true" /><span>{itemLabel}</span>
        </button>
      ))}
      {commands.length === 0 && <div className={styles.emptyMenu}>{empty}</div>}
    </div>
  );
}

function ToolButton({
  label, icon: Icon, onClick, active, disabled, expanded, children, danger,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  children?: ReactNode;
  danger?: boolean;
}) {
  return (
    <button type="button" className={styles.tool} aria-label={label} title={label}
      aria-pressed={active} aria-expanded={expanded} disabled={disabled} data-danger={danger}
      onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      <Icon size={16} aria-hidden="true" />{children}
    </button>
  );
}

const colors = [
  ["墨黑", "#202631"], ["深灰", "#596579"], ["红色", "#c83b46"], ["橙色", "#b45116"],
  ["绿色", "#14785b"], ["蓝色", "#2563eb"], ["紫色", "#783cc3"], ["粉色", "#ac3670"],
];
const highlights = [
  ["黄色", "#fff0ab"], ["橙色", "#ffdec6"], ["绿色", "#c7f0de"], ["蓝色", "#dce9ff"],
  ["紫色", "#eadcfc"], ["粉色", "#faddEC"],
];

type Panel = "insert" | "link" | "color" | "highlight";

export function PrdToolbar({
  editor,
  commands,
  fullscreen = false,
  onToggleFullscreen,
}: {
  editor: Editor;
  commands: InsertCommand[];
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [href, setHref] = useState("");
  const [linkError, setLinkError] = useState(false);
  const panelAnchor = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!panel) return;
    const closeOutside = (event: PointerEvent) => {
      if (panelAnchor.current?.contains(event.target as HTMLElement)) return;
      setPanel(null);
    };
    // Install after the trigger's pointerdown has completed.
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [panel]);

  const run = () => editor.chain().focus();
  const inTable = editor.isActive("table");
  const active = (name: string) => editor.isActive(name);
  const heading = editor.getAttributes("heading").level ?? "";
  const size = editor.getAttributes("textStyle").fontSize ?? "";
  const align = editor.getAttributes("heading").textAlign || editor.getAttributes("paragraph").textAlign || "left";
  const blockOptions = commands.filter((item) => !item.slashOnly && (!inTable || !item.outsideTable));

  function togglePanel(next: Panel, anchor: HTMLDivElement | null) {
    panelAnchor.current = anchor;
    if (next === "link") {
      setHref(editor.getAttributes("link").href ?? "");
      setLinkError(false);
    }
    setPanel((current) => current === next ? null : next);
  }

  const alignButtons = [
    { value: "left", label: "左对齐", icon: AlignLeft },
    { value: "center", label: "居中对齐", icon: AlignCenter },
    { value: "right", label: "右对齐", icon: AlignRight },
    { value: "justify", label: "两端对齐", icon: AlignJustify },
  ];

  function renderPalette(type: "color" | "highlight") {
    const highlight = type === "highlight";
    const title = highlight ? "高亮" : "文字颜色";
    return (
      <div className={styles.anchor}>
        <ToolButton label={title} icon={highlight ? Highlighter : WholeWord}
          active={highlight ? active("highlight") : Boolean(editor.getAttributes("textStyle").color)}
          expanded={panel === type} onClick={() => togglePanel(type, toolbar.current?.querySelector('[data-palette="' + type + '"]') ?? null)}>
          <ChevronDown size={11} aria-hidden="true" />
        </ToolButton>
        {panel === type && (
          <div className={styles.popup + " " + styles.palette} role="group" aria-label={title}>
            <div className={styles.swatches}>
              {(highlight ? highlights : colors).map(([label, color]) => (
                <button key={color} type="button" aria-label={label} title={label} style={{ backgroundColor: color }}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => {
                    setPanel(null);
                    if (highlight) run().setHighlight({ color }).run();
                    else run().setColor(color).run();
                  }} />
              ))}
            </div>
            <button type="button" className={styles.command} onMouseDown={(event) => event.preventDefault()} onClick={() => {
              setPanel(null);
              if (highlight) run().unsetHighlight().run();
              else run().unsetColor().run();
            }}>{highlight ? "移除高亮" : "默认颜色"}</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={toolbar} className={styles.toolbar} onKeyDown={(event) => {
      if (event.key !== "Escape" || !panel) return;
      event.stopPropagation();
      setPanel(null);
      editor.commands.focus();
    }}>
      <div className={styles.toolRow} role="group" aria-label="文档格式工具栏">
        {!collapsed && (
          <div className={styles.toolGroups}>
            <div className={styles.toolGroup}>
              <div className={styles.anchor} data-insert>
                <ToolButton label="插入" icon={Plus} expanded={panel === "insert"}
                  onClick={() => togglePanel("insert", toolbar.current?.querySelector("[data-insert]") ?? null)}>
                  插入 <ChevronDown size={12} aria-hidden="true" />
                </ToolButton>
                {panel === "insert" && (
                  <CommandList commands={blockOptions} label="插入内容" onSelect={(index) => {
                    setPanel(null);
                    blockOptions[index].run(run());
                  }} />
                )}
              </div>
            </div>

            <div className={styles.toolGroup}>
              <ToolButton label="撤销" icon={Undo2} disabled={!editor.can().undo()} onClick={() => run().undo().run()} />
              <ToolButton label="重做" icon={Redo2} disabled={!editor.can().redo()} onClick={() => run().redo().run()} />
              <ToolButton label="清除格式" icon={Eraser} onClick={() => {
                const chain = run().unsetAllMarks().unsetTextAlign();
                if (!inTable) chain.clearNodes();
                chain.run();
              }} />
            </div>

            <div className={styles.toolGroup}>
              <select className={styles.select} aria-label="段落样式" title="段落样式" value={heading}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (value === 1 || value === 2 || value === 3 || value === 4) run().setHeading({ level: value }).run();
                  else run().setParagraph().run();
                }}>
                <option value="">正文</option>
                {[1, 2, 3, 4].map((level) => <option key={level} value={level}>标题 {level}</option>)}
                {heading > 4 && <option value={heading}>标题 {heading}</option>}
              </select>
              <select className={styles.select} aria-label="字号" title="字号（px）" value={size}
                onChange={(event) => {
                  if (event.target.value) run().setFontSize(event.target.value).run();
                  else run().unsetFontSize().run();
                }}>
                <option value="">字号</option>
                {[12, 14, 16, 18, 20, 24, 28, 32].map((value) => <option key={value} value={value + "px"}>{value}</option>)}
                {size && ![12, 14, 16, 18, 20, 24, 28, 32].some((value) => size === value + "px") && <option value={size}>{size}</option>}
              </select>
            </div>

            <div className={styles.toolGroup}>
              <ToolButton label="加粗" icon={Bold} active={active("bold")} onClick={() => run().toggleBold().run()} />
              <ToolButton label="斜体" icon={Italic} active={active("italic")} onClick={() => run().toggleItalic().run()} />
              <ToolButton label="下划线" icon={Underline} active={active("underline")} onClick={() => run().toggleUnderline().run()} />
              <ToolButton label="删除线" icon={Strikethrough} active={active("strike")} onClick={() => run().toggleStrike().run()} />
              <ToolButton label="行内代码" icon={Code} active={active("code")} onClick={() => run().toggleCode().run()} />
              <div data-palette="color">{renderPalette("color")}</div>
              <div data-palette="highlight">{renderPalette("highlight")}</div>
            </div>

            <div className={styles.toolGroup}>
              <ToolButton label="无序列表" icon={List} active={active("bulletList")} disabled={inTable} onClick={() => run().toggleBulletList().run()} />
              <ToolButton label="有序列表" icon={ListOrdered} active={active("orderedList")} disabled={inTable} onClick={() => run().toggleOrderedList().run()} />
              <ToolButton label="待办列表" icon={ListChecks} active={active("taskList")} disabled={inTable} onClick={() => run().toggleTaskList().run()} />
              <div className={styles.anchor} data-link>
                <ToolButton label="链接" icon={Link2} active={active("link")} expanded={panel === "link"}
                  onClick={() => togglePanel("link", toolbar.current?.querySelector("[data-link]") ?? null)} />
                {panel === "link" && (
                  <form className={styles.popup + " " + styles.linkForm} onSubmit={(event) => {
                    event.preventDefault();
                    const url = href.trim();
                    if (!isPrdLink(url)) {
                      setLinkError(true);
                      return;
                    }
                    const chain = run().extendMarkRange("link");
                    if (editor.state.selection.empty && !active("link")) {
                      chain.insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }).run();
                    } else chain.setLink({ href: url }).run();
                    setPanel(null);
                  }}>
                    <label htmlFor={undefined}>
                      链接地址
                      <input type="text" autoFocus value={href} placeholder="https://"
                        onChange={(event) => { setHref(event.target.value); setLinkError(false); }} />
                    </label>
                    {linkError && <p role="alert">请输入有效的链接地址</p>}
                    <div>
                      {active("link") && <button type="button" onClick={() => {
                        run().extendMarkRange("link").unsetLink().run();
                        setPanel(null);
                      }}>移除链接</button>}
                      <button type="submit">应用</button>
                    </div>
                  </form>
                )}
              </div>
            </div>

            <div className={styles.toolGroup}>
              {alignButtons.map(({ value, label, icon }) => (
                <ToolButton key={value} label={label} icon={icon} active={align === value}
                  onClick={() => run().setTextAlign(value).run()} />
              ))}
              <ToolButton label="引用" icon={Quote} active={active("blockquote")} disabled={inTable} onClick={() => run().toggleBlockquote().run()} />
            </div>
          </div>
        )}
        <div className={styles.collapse}>
          {onToggleFullscreen && (
            <ToolButton
              label={fullscreen ? "退出放大编辑 (ESC)" : "放大编辑"}
              icon={fullscreen ? Minimize2 : Maximize2}
              active={fullscreen}
              onClick={onToggleFullscreen}
            >
              {fullscreen ? "退出放大" : "放大编辑"}
            </ToolButton>
          )}
          <ToolButton label={collapsed ? "展开格式工具栏" : "收起格式工具栏"}
            icon={collapsed ? ChevronDown : ChevronUp} expanded={!collapsed}
            onClick={() => { setCollapsed(!collapsed); setPanel(null); }}>
            {collapsed ? "展开" : "收起"}
          </ToolButton>
        </div>
      </div>
      {inTable && (
        <div className={styles.tableTools} role="group" aria-label="表格工具">
          <span><Table2 size={14} /> 表格</span>
          <ToolButton label="在上方添加行" icon={Plus} onClick={() => run().addRowBefore().run()}>上行</ToolButton>
          <ToolButton label="在下方添加行" icon={Plus} onClick={() => run().addRowAfter().run()}>下行</ToolButton>
          <ToolButton label="在左侧添加列" icon={Plus} onClick={() => run().addColumnBefore().run()}>左列</ToolButton>
          <ToolButton label="在右侧添加列" icon={Plus} onClick={() => run().addColumnAfter().run()}>右列</ToolButton>
          <ToolButton label="删除当前行" icon={Minus} onClick={() => run().deleteRow().run()}>删行</ToolButton>
          <ToolButton label="删除当前列" icon={Minus} onClick={() => run().deleteColumn().run()}>删列</ToolButton>
          <ToolButton label="删除表格" icon={Trash2} danger onClick={() => run().deleteTable().run()} />
        </div>
      )}
    </div>
  );
}
