"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { CheckCircle2, ChevronsRight, Clock3, Layers, PauseCircle, Plus, RefreshCw, Search, Settings2, X, XCircle } from "lucide-react";
import type { SettingsTab } from "@/components/SettingsModal";
import type { IntakePoolData, IntakePoolStatus, IntakeTicket, RequirementPoolMeta } from "@/types/workbench";
import styles from "./IntakeDesk.module.css";

export interface IntakeDeskProps {
  active?: boolean;
  helpdeskConfigured: boolean;
  onOpenSettings: (tab?: SettingsTab) => void;
  onActiveCountChange?: (activeCount: number) => void;
  onOpenInWorkbench: (poolId: string) => Promise<void> | void;
  onPoolMutated?: () => Promise<void> | void;
}

const filters = { active: "处理中", suspended: "已挂起", completed: "已完结", rejected: "已拒绝", all: "全部" };
const filterIcons: Record<Filter, ComponentType<{ className?: string }>> = {
  active: Clock3,
  suspended: PauseCircle,
  completed: CheckCircle2,
  rejected: XCircle,
  all: Layers,
};
const stages = ["需求来源", "代码助手匹配分析", "流向工作台"];
type Filter = keyof typeof filters;
type Stage = 1 | 2 | 3;
type Selection = { id: string; stage: Stage | null };
type Draft = Partial<Pick<IntakeTicket, "workbench_title" | "pm_note">>;
type Reply = { pool: IntakePoolData; ticket?: IntakeTicket; poolMeta?: RequirementPoolMeta; added?: number };
const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

function bucket(status: IntakePoolStatus): Filter {
  if (status === "clarifying" || status === "clarified") return "active";
  return status === "in_workbench" ? "completed" : status;
}

async function post(action: string, body: object): Promise<Reply> {
  const response = await fetch("/api/intake/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "工单操作失败");
  return data;
}

function LiquidFilterBar({
  active,
  current,
  counts,
  onSelect,
}: {
  active: boolean;
  current: Filter;
  counts: Record<Filter, number>;
  onSelect: (key: Filter) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<Filter, HTMLButtonElement>>(new Map());
  const prevRef = useRef<Filter>(current);
  const [rect, setRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [stretching, setStretching] = useState(false);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeBtn = itemRefs.current.get(current);
    if (!container || !activeBtn) return;
    const cBox = container.getBoundingClientRect();
    const bBox = activeBtn.getBoundingClientRect();
    if (!bBox.width || !bBox.height) return;
    setRect({
      left: bBox.left - cBox.left,
      top: bBox.top - cBox.top,
      width: bBox.width,
      height: bBox.height,
    });
  }, [current]);

  useLayoutEffect(() => {
    if (!active) return;
    measure();
    if (prevRef.current !== current) {
      prevRef.current = current;
      setStretching(true);
      const timer = window.setTimeout(() => setStretching(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [active, current, measure]);

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    window.addEventListener("resize", measure);
    const raf = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [active, measure]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label="工单状态"
      className="relative grid w-full grid-cols-2 gap-2 rounded-[14px] border border-white/80 bg-white/30 p-1.5 backdrop-blur-xl sm:grid-cols-5"
      style={{
        boxShadow:
          "inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 8px 24px rgba(15, 23, 42, 0.05)",
      }}
    >
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-0 rounded-[10px] border border-white/95 bg-gradient-to-b from-white/92 via-white/76 to-white/60"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            transform: stretching ? "scaleX(1.06) scaleY(0.94)" : "scaleX(1) scaleY(1)",
            transition:
              "left 440ms cubic-bezier(0.34, 1.38, 0.64, 1), top 440ms cubic-bezier(0.34, 1.38, 0.64, 1), width 440ms cubic-bezier(0.34, 1.38, 0.64, 1), height 440ms cubic-bezier(0.34, 1.38, 0.64, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
            boxShadow:
              "inset 0 1px 0 rgba(255, 255, 255, 1), 0 8px 22px rgba(15, 23, 42, 0.09), 0 1px 4px rgba(15, 23, 42, 0.05)",
          }}
        />
      )}

      {(Object.keys(filters) as Filter[]).map((key) => {
        const Icon = filterIcons[key];
        const isCurrent = current === key;
        return (
          <button
            key={key}
            ref={(el) => {
              if (el) itemRefs.current.set(key, el);
              else itemRefs.current.delete(key);
            }}
            type="button"
            role="tab"
            aria-selected={isCurrent}
            aria-pressed={isCurrent}
            onClick={() => onSelect(key)}
            className={`relative z-10 flex min-w-0 items-center gap-2.5 rounded-[10px] px-3.5 py-2.5 text-left transition-colors duration-200 sm:px-4 ${
              isCurrent ? "text-[#18181b]" : "text-[#71717a] hover:text-[#18181b]"
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all duration-200 ${
                isCurrent
                  ? "bg-[#18181b] text-white shadow-[0_3px_10px_rgba(15,23,42,0.22)]"
                  : "bg-black/[0.06] text-[#52525b]"
              }`}
            >
              {counts[key]}
            </span>
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold sm:text-[13.5px]">
              <Icon
                className={`hidden h-3.5 w-3.5 shrink-0 lg:block ${
                  isCurrent ? "text-[#18181b]" : "text-[#71717a]"
                }`}
              />
              <span className="min-w-0 truncate">{filters[key]}</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}

type Port = "left" | "right" | "top" | "bottom";
type BadgeTone = "default" | "green" | "amber" | "purple" | "blue";
function Card({ name, title, tag, badge, badgeTone = "default", summary, ports, selected, pending, dormant, thinking, disabled, onOpen, children }: {
  name: string; title: string; tag: string; badge?: ReactNode; badgeTone?: BadgeTone; summary?: string; ports: Port[];
  selected?: boolean; pending?: boolean; dormant?: boolean; thinking?: boolean; disabled?: boolean; onOpen: () => void; children?: ReactNode;
}) {
  return <article className={cx(styles.card, selected && styles.selectedCard, pending && styles.pending, dormant && !selected && styles.dormant, thinking && styles.thinking)}>
    {ports.map(port => <i key={port} data-port={name + "-" + port} className={cx(styles.port, styles[port])} />)}
    <button type="button" className={styles.cardFace} disabled={disabled} onClick={onOpen} aria-pressed={!!selected}>
      <span className={styles.tag}>{tag}{badge && <small className={badgeTone !== "default" ? styles["badge_" + badgeTone] : undefined}>{badge}</small>}</span>
      <strong>{title}</strong>{summary && <span className={styles.summary}>{summary}</span>}
    </button>
    {children}
  </article>;
}

function Lane({ ticket: t, selection, onSelect, onLife }: {
  ticket: IntakeTicket; selection: Selection | null;
  onSelect: (stage: Stage | null) => void; onLife: (status: IntakePoolStatus) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<string[]>([]);
  const selected = selection?.id === t.id;
  const active = (stage: Stage) => selected && selection.stage === stage;

  useEffect(() => {
    const lane = ref.current;
    if (!lane) return;
    let frame = 0;
    function measure() {
      if (!lane) return;
      const origin = lane.querySelector("svg")!.getBoundingClientRect();
      const points = new Map<string, { x: number; y: number }>();
      for (const el of lane.querySelectorAll<HTMLElement>("[data-port]")) {
        const rect = el.getBoundingClientRect();
        points.set(el.dataset.port!, { x: rect.left + rect.width / 2 - origin.left, y: rect.top + rect.height / 2 - origin.top });
      }
      const edges: string[] = [];
      function link(from: string, to: string) {
        const a = points.get(from), b = points.get(to);
        if (!a || !b) return;
        const x = (a.x + b.x) / 2;
        edges.push(`M ${a.x} ${a.y} C ${x} ${a.y}, ${x} ${b.y}, ${b.x} ${b.y}`);
      }
      link("source-right", "code-left");
      link("code-right", "work-left");
      setPaths(edges);
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(lane);
    lane.querySelectorAll("article").forEach(el => observer.observe(el));
    schedule();
    window.addEventListener("resize", schedule);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", schedule); };
  }, []);

  const isHelpdesk = t.source_type === "helpdesk";
  const isManual = !isHelpdesk && (t.source_label === "手动创建" || t.helpdesk_status === "手动创建");
  const sourceTag = isHelpdesk ? "① Helpdesk" : isManual ? "① 手动创建" : "① 其他 · " + t.source_label;
  const sourceBadge = isHelpdesk ? (t.helpdesk_status || "Helpdesk") : isManual ? "手动创建" : "外部入池";
  const sourceTone: BadgeTone = isHelpdesk ? "amber" : isManual ? "blue" : "purple";

  return <div ref={ref} className={cx(styles.lane, selected && styles.selectedLane)}
    onClick={e => { if (!(e.target as Element).closest("button")) onSelect(null); }}>
    <svg className={styles.edges} aria-hidden="true">{paths.map((d, i) => <g key={i}>
      <path d={d} className={selected ? styles.edgeActive : undefined} />
      {selected && <path d={d} className={styles.flow} />}
    </g>)}</svg>
    <Card name="source" tag={sourceTag} badge={sourceBadge} badgeTone={sourceTone}
      title={`#${t.id} · ${t.title}`} summary={isHelpdesk ? (t.module || t.product) : undefined}
      selected={active(1)} ports={["right"]} onOpen={() => onSelect(1)}>
      <div className={styles.quick}>
        {bucket(t.pool_status) === "active" ? <>
          <button onClick={() => onLife("suspended")}>挂起</button>
          <button onClick={() => onLife("rejected")}>拒绝</button>
          <button onClick={() => onLife("completed")}>完结</button>
        </> : <><small>{filters[bucket(t.pool_status)]}</small><button
          onClick={() => onLife(t.clarification.complete ? "clarified" : "clarifying")}>恢复处理</button></>}
      </div>
    </Card>
    <Card name="code" tag="② 代码助手" badge={t.code_checked ? "已核查" : "待匹配"} badgeTone={t.code_checked ? "green" : "default"}
      title="代码现状匹配分析" summary={t.code_checked ? `${t.code_findings.length} 条匹配明细` : "查看代码库匹配情况"}
      ports={["left", "right"]} selected={active(2)} onOpen={() => onSelect(2)} />
    <Card name="work" tag="③ 工作台" badge={t.pm_work_id ? "已流转" : "待确认"} badgeTone={t.pm_work_id ? "green" : "blue"}
      title={t.pm_work_id ? t.workbench_title : "待确认流向工作台"} summary={t.pm_work_id || "填写标题和拍板说明后流向需求池"}
      ports={["left"]} pending={!t.pm_work_id} selected={active(3)} onOpen={() => onSelect(3)} />
  </div>;
}

function SourceDetails({ ticket: t }: { ticket: IntakeTicket }) {
  const hd = t.source_type === "helpdesk";
  return <>
    <h3>{t.title}</h3><p>{t.source_label} · {t.module || t.product || "未指定模块"}</p>
    {hd ? <>
      <ol className={styles.timeline}>{[
        ["提报", t.submitter, t.created_at, t.dept], ["初审", t.examiner, t.examiner_at],
        ["复审", t.reviewer, t.reviewer_at, t.helpdesk_status], ["产品接单", "已入接单台"],
      ].map(([step, person, date, info]) => <li key={step}>
        <strong>{step} · {person || "暂无记录"}</strong>{date && <time>{date}</time>}{info && <p>{info}</p>}
      </li>)}</ol>
      {/^https?:\/\//i.test(t.helpdesk_url) && <a href={t.helpdesk_url} target="_blank" rel="noopener noreferrer">打开 Helpdesk 原单 ↗</a>}
    </> : <p>提报人 · {t.submitter || "未填写"}<br />入池时间 · {t.created_at}</p>}
    {(t.content || !hd) && <section><h4>需求全文</h4><p className={styles.box}>{t.content || "未提供详细内容"}</p></section>}
  </>;
}

export function IntakeDesk({ active = true, helpdeskConfigured, onOpenSettings, onActiveCountChange, onOpenInWorkbench, onPoolMutated }: IntakeDeskProps) {
  const [pool, setPool] = useState<IntakePoolData | null>(null);
  const [filter, setFilter] = useState<Filter>("active");
  const [search, setSearch] = useState("");
  const [sel, setSel] = useState<Selection | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [message, setMessage] = useState<{ type: "info" | "error"; text: string } | null>(null);
  const [messageSeconds, setMessageSeconds] = useState(5);

  useEffect(() => {
    if (!message || message.type === "error") return;
    setMessageSeconds(5);
    let seconds = 5;
    const timer = setInterval(() => {
      seconds -= 1;
      setMessageSeconds(seconds);
      if (seconds === 0) setMessage(null);
    }, 1000);
    return () => clearInterval(timer);
  }, [message]);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [createError, setCreateError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draftsRef = useRef(drafts);
  const queue = useRef(Promise.resolve());
  const acting = useRef(false);
  const [saving, setSaving] = useState(0);
  const inform = (err: unknown) => setMessage({ type: "error", text: err instanceof Error ? err.message : "操作失败，请重试" });
  const poolReceived = useRef(false);
  const mutationVersion = useRef(0);
  function applyMutation(next: IntakePoolData) {
    mutationVersion.current++;
    poolReceived.current = true;
    setPool(next);
  }
  useEffect(() => {
    if (!helpdeskConfigured) {
      poolReceived.current = false;
      setPool(null);
      setSel(null);
      setLoadError(false);
      return;
    }
    // The initial read supplies the global badge, including on a workbench-first visit.
    if (!active && poolReceived.current) return;
    const version = mutationVersion.current;
    const abort = new AbortController();
    setLoadError(false);
    fetch("/api/intake/pool", { cache: "no-store", signal: abort.signal }).then(async res => {
      if (!res.ok) throw new Error("读取接单台工单失败");
      const data: IntakePoolData = await res.json();
      if (!abort.signal.aborted && version === mutationVersion.current) {
        poolReceived.current = true;
        setPool(data);
      }
    }).catch(err => { if (!abort.signal.aborted) { inform(err); setLoadError(true); } });
    return () => abort.abort();
  }, [active, helpdeskConfigured, loadAttempt]);
  const tickets = helpdeskConfigured ? (pool?.tickets ?? []) : [];
  const counts = { active: 0, suspended: 0, completed: 0, rejected: 0, all: tickets.length };
  for (const t of tickets) counts[bucket(t.pool_status)]++;
  const poolReady = pool !== null;
  useEffect(() => {
    if (!helpdeskConfigured) {
      onActiveCountChange?.(0);
      return;
    }
    if (poolReady) onActiveCountChange?.(counts.active);
  }, [helpdeskConfigured, poolReady, counts.active, onActiveCountChange]);
  const close = useCallback(() => {
    setDrawerOpen(false);
    setSel(prev => prev && { ...prev, stage: null });
  }, []);
  const collapse = useCallback(() => setDrawerOpen(false), []);
  useEffect(() => {
    if (!active || !sel?.stage || !drawerOpen) return;
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector('[aria-modal="true"]')) close(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [active, sel?.stage, drawerOpen, close]);

  const query = search.trim().toLowerCase();
  const visible = tickets.filter(t => (filter === "all" || bucket(t.pool_status) === filter) &&
    [t.id, t.title, t.workbench_title].some(v => v.toLowerCase().includes(query)));
  const ticket = tickets.find(t => sel?.id === t.id);
  const draft = ticket && drafts[ticket.id];
  const title = draft?.workbench_title ?? ticket?.workbench_title ?? "";
  const note = draft?.pm_note ?? ticket?.pm_note ?? "";

  function changeDraft(id: string, patch: Draft) {
    const next = { ...draftsRef.current, [id]: { ...draftsRef.current[id], ...patch } };
    draftsRef.current = next;
    setDrafts(next);
  }
  // Commit edits in event order so blur, quick picks and push cannot overtake each other.
  function saveDraft(id: string) {
    const save = queue.current.then(async () => {
      const pending = draftsRef.current[id];
      if (!pending || !Object.keys(pending).length) return;
      applyMutation((await post("ticket/update", { id, ...pending })).pool);
      if (pending === draftsRef.current[id]) {
        const next = { ...draftsRef.current };
        delete next[id]; draftsRef.current = next; setDrafts(next);
      }
    });
    queue.current = save.catch(() => {});
    return save;
  }
  function commit(id: string) {
    setSaving(n => n + 1);
    void saveDraft(id).catch(inform).finally(() => setSaving(n => n - 1));
  }
  async function act(label: string, fn: () => Promise<void>) {
    if (acting.current) return;
    acting.current = true; setBusy(label); setMessage(null);
    try { await queue.current; await fn(); } catch (err) { inform(err); }
    finally { acting.current = false; setBusy(""); }
  }
  function createTicket(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    const cleanContent = newContent.trim();
    if (!cleanTitle || !cleanContent) {
      setCreateError("请填写需求标题和需求内容");
      return;
    }
    setCreateError("");
    void act("create", async () => {
      try {
        const data = await post("ticket/create", {
          title: cleanTitle,
          content: cleanContent,
        });
        applyMutation(data.pool);
        setFilter("active");
        setSearch("");
        setCreateOpen(false);
        setNewTitle("");
        setNewContent("");
        if (data.ticket) {
          setSel({ id: data.ticket.id, stage: 1 });
          setDrawerOpen(true);
          setMessage({ type: "info", text: `已创建工单 #${data.ticket.id}` });
        }
      } catch (err) {
        setCreateError(err instanceof Error ? err.message : "创建失败");
        throw err;
      }
    });
  }

  function sync() {
    if (!helpdeskConfigured) {
      setMessage({ type: "error", text: "请先在 Helpdesk 设置中填写姓名和 API Key" });
      onOpenSettings("helpdesk");
      return;
    }
    void act("sync", async () => {
      const data = await post("sync", {});
      applyMutation(data.pool); setMessage({ type: "info", text: `同步完成，新增 ${data.added ?? 0} 条工单` });
    });
  }
  function lifecycle(id: string, status: IntakePoolStatus) {
    void act("update", async () => {
      await saveDraft(id);
      const data = await post("ticket/update", { id, pool_status: status, status_reason: "" });
      applyMutation(data.pool); setMessage({ type: "info", text: `工单 #${id} 已移至「${filters[bucket(status)]}」` });
      setSel(prev => prev?.id === id ? null : prev);
    });
  }
  function jump(stage: Stage) {
    if (ticket) {
      setSel({ id: ticket.id, stage });
      setDrawerOpen(true);
    }
  }
  function codeCheck() {
    if (!ticket) return;
    void act("code", async () => {
      applyMutation((await post("ticket/code-check", { id: ticket.id })).pool);
      setMessage({ type: "info", text: "代码核查已完成" });
    });
  }
  function push() {
    if (!ticket || !title.trim() || !note.trim()) return;
    void act("push", async () => {
      await saveDraft(ticket.id);
      const data = await post("ticket/push-to-workbench", { id: ticket.id, workbench_title: title.trim(), pm_note: note.trim() });
      applyMutation(data.pool);
      setSel(prev => prev?.id === ticket.id ? { ...prev, stage: 3 } : prev);
      setDrawerOpen(true);
      setMessage({ type: "info", text: "已流向工作台需求池" }); await onPoolMutated?.();
    });
  }

  if (!helpdeskConfigured) {
    return (
      <section
        aria-label="接单台"
        className="flex min-h-[460px] flex-col items-center justify-center rounded-[20px] border border-white/80 bg-white/55 px-6 py-16 text-center backdrop-blur-xl"
        style={{
          boxShadow:
            "inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 12px 32px rgba(15, 23, 42, 0.05)",
        }}
      >
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-black/[0.08] bg-white text-[#18181b] shadow-xs">
          <Settings2 className="h-5 w-5" />
        </div>
        <h2 className="text-base font-semibold text-[#18181b]">请先配置 Helpdesk</h2>
        <p className="mt-2 max-w-md text-xs leading-relaxed text-[#71717a]">
          接单台流程为「需求来源 → 代码助手匹配分析 → 流向工作台」。请先在设置中填写你的姓名和 Helpdesk API Key。
        </p>
        <button
          type="button"
          onClick={() => onOpenSettings("helpdesk")}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#18181b] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(15,23,42,0.14)] transition hover:bg-[#27272a]"
        >
          <Settings2 className="h-3.5 w-3.5" />
          <span>前往配置 Helpdesk</span>
        </button>
      </section>
    );
  }

  return <div className="flex min-w-0 flex-col gap-5">
    <div className="flex flex-col gap-3 lg:flex-row lg:items-stretch">
      <div className="min-w-0 flex-1">
        <LiquidFilterBar
          active={active}
          current={filter}
          counts={counts}
          onSelect={(key) => { setFilter(key); setSel(null); }}
        />
      </div>
      <div
        aria-label="接单台操作"
        className="flex shrink-0 items-center gap-1.5 rounded-[14px] border border-white/80 bg-white/30 p-1.5 backdrop-blur-xl"
        style={{
          boxShadow:
            "inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 8px 24px rgba(15, 23, 42, 0.05)",
        }}
      >
        <label className="flex h-10 flex-1 items-center gap-2 rounded-[10px] border border-white/90 bg-white/75 px-3 text-xs text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition focus-within:bg-white lg:w-44 lg:flex-none">
          <Search className="h-3.5 w-3.5 shrink-0 text-[#71717a]" />
          <input
            type="search"
            aria-label="搜索编号或需求标题"
            placeholder="搜索编号或标题"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setSel(null); }}
            className="min-w-0 flex-1 bg-transparent text-xs text-[#18181b] placeholder:text-[#71717a] focus:outline-none"
          />
        </label>
        <button
          type="button"
          disabled={!!busy || !pool}
          onClick={() => { setCreateError(""); setCreateOpen(true); }}
          className="flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-[#18181b] bg-[#18181b] px-3.5 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(15,23,42,0.12)] transition hover:bg-[#27272a] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span>创建</span>
        </button>
        <button
          type="button"
          disabled={!!busy || !pool}
          onClick={sync}
          className="flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-white/90 bg-white/75 px-3.5 text-xs font-semibold text-[#18181b] shadow-[0_4px_14px_rgba(15,23,42,0.06)] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
        >
          <RefreshCw className={`h-3.5 w-3.5 shrink-0 text-[#52525b] ${busy === "sync" ? "animate-spin" : ""}`} />
          <span>{busy === "sync" ? "同步中…" : "同步 Helpdesk"}</span>
        </button>
      </div>
    </div>

    <section className={styles.desk} aria-label="接单台">
      {message && <div role={message.type === "error" ? "alert" : "status"} className={styles.notice}><span>{message.text}</span>{message.type === "error" ? <button aria-label="关闭提示" onClick={() => setMessage(null)}><X size={14}/></button> : <span className={styles.noticeCountdown}>{messageSeconds}s 后消失</span>}</div>}
    <div className={styles.viewport}>
      {visible.length ? <div className={styles.canvas}>
        <div className={styles.columns}>{stages.map((name, i) => <div key={name}><b>{i + 1}</b>{name}</div>)}</div>
        {visible.map(t => <Lane key={t.id} ticket={t} selection={sel}
          onSelect={stage => { setSel(stage ? { id: t.id, stage } : null); setDrawerOpen(!!stage); }}
          onLife={status => lifecycle(t.id, status)} />)}
      </div> : <div className={styles.empty}>{loadError ? <button onClick={() => setLoadAttempt(n => n + 1)}>重新加载工单</button>
        : !pool ? "正在读取工单…" : query ? "没有匹配的工单" : "当前状态下暂无工单"}</div>}
    </div>
    {ticket && sel?.stage && drawerOpen && <aside className={styles.drawer} role="dialog" aria-label={stages[sel.stage - 1]}>
      <header><div><small>#{ticket.id}</small><h2>{stages[sel.stage - 1]}</h2></div>
        <div className={styles.drawerActions}>
          <button type="button" className={styles.collapseBtn} aria-label="收起抽屉" onClick={collapse}><ChevronsRight size={15} /><span>收起</span></button>
          <button type="button" aria-label="关闭详情" onClick={close}><X size={18} /></button>
        </div>
      </header>
      <div className={styles.body} key={ticket.id + "-" + sel.stage}>
        {(ticket.pool_status === "suspended" || ticket.pool_status === "rejected") && ticket.status_reason &&
          <p className={styles.reason}>{filters[bucket(ticket.pool_status)]} · {ticket.status_reason}</p>}
        {sel.stage === 1 && <SourceDetails ticket={ticket} />}
        {sel.stage === 2 && <>
          <h3>{ticket.title}</h3><details className={styles.box}><summary>
            {ticket.code_checked ? "已完成代码核查" : "待匹配代码库"} · {ticket.code_findings.length} 条明细
          </summary>{ticket.code_findings.length ? <ul>{ticket.code_findings.map((f, i) => <li key={i}>{f}</li>)}</ul> : <p>暂无代码匹配明细</p>}</details>
          <div className={styles.actions}>
            {!ticket.code_checked && <button disabled={!!busy} onClick={codeCheck}>{busy === "code" ? "分析中…" : "开始代码分析"}</button>}
            <button className={styles.primary} onClick={() => jump(3)}>前往流向工作台 →</button>
          </div>
        </>}
        {sel.stage === 3 && (ticket.pm_work_id ? <>
          <p className={styles.success}>已流向工作台</p><h3>{ticket.workbench_title}</h3>
          <dl><dt>工作台需求池 ID</dt><dd>{ticket.pm_work_id}</dd></dl>
          <button className={styles.primary} disabled={!!busy} onClick={() => void act("open", async () => { await onOpenInWorkbench(ticket.pm_work_id!); })}>从工作台打开 →</button>
        </> : <>
          <h3>补全工作台信息</h3>
          <div className={styles.titleField}><label htmlFor="intake-work-title">工作台需求标题（必填）</label>
            <button disabled={!!busy} onClick={() => { changeDraft(ticket.id, { workbench_title: ticket.title }); commit(ticket.id); }}>填入原标题</button></div>
          <input id="intake-work-title" required disabled={!!busy} value={title} onChange={e => changeDraft(ticket.id, { workbench_title: e.target.value })} onBlur={() => commit(ticket.id)} />
          <label>拍板补充说明（必填）<textarea required value={note} disabled={!!busy}
            onChange={e => changeDraft(ticket.id, { pm_note: e.target.value })} onBlur={() => commit(ticket.id)} /></label>
          <div className={styles.actions}>
            <button className={styles.primary} disabled={!!busy || !title.trim() || !note.trim()} onClick={push}>确认流向工作台</button>
          </div>
          {saving > 0 && <small role="status">正在保存…</small>}
        </>)}
      </div>
    </aside>}
    </section>

    {createOpen && (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="新建接单台需求"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm"
        onClick={(e) => { if (e.target === e.currentTarget && busy !== "create") setCreateOpen(false); }}
      >
        <form
          onSubmit={createTicket}
          className="w-full max-w-lg rounded-2xl border border-white/90 bg-white/95 p-5 shadow-2xl backdrop-blur-xl"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#18181b]">创建新需求到接单台</h2>
            <button
              type="button"
              aria-label="关闭弹窗"
              disabled={busy === "create"}
              onClick={() => setCreateOpen(false)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#71717a] transition hover:bg-black/5 hover:text-[#18181b]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {createError && (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {createError}
            </div>
          )}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#18181b]">需求标题 *</label>
              <input
                type="text"
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="简明概括需求，如：门店盘点支持扫码批量录入"
                className="w-full rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-[#18181b] placeholder:text-[#a1a1aa] focus:border-[#18181b] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#18181b]">需求内容 / 背景 *</label>
              <textarea
                rows={4}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="描述业务场景、诉求与痛点..."
                className="w-full resize-y rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-[#18181b] placeholder:text-[#a1a1aa] focus:border-[#18181b] focus:outline-none"
              />
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              disabled={busy === "create"}
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-medium text-[#52525b] transition hover:bg-[#f4f4f5]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={busy === "create" || !newTitle.trim() || !newContent.trim()}
              className="rounded-xl bg-[#18181b] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#27272a] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy === "create" ? "创建中…" : "创建并入池"}
            </button>
          </div>
        </form>
      </div>
    )}
  </div>;
}
