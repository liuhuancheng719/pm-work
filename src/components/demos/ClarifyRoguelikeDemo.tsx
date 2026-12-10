"use client";

import {
  ArrowLeft, ArrowRight, BellRing, Check, ChevronRight, Copy, Layers,
  PencilLine, RotateCcw, ShieldCheck, Shuffle, Sparkles, Volume2, VolumeX, Warehouse, Workflow, Zap,
} from "lucide-react";
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type PointerEvent, type ReactNode,
} from "react";
import styles from "./ClarifyRoguelikeDemo.module.css";

const caseTitle = "门店异常退货自动拦截与审批流";

const rarityDetails = {
  epic: { badge: "AI 推荐 · 紫卡", name: "紫卡" },
  rare: { badge: "备选方案 · 蓝卡", name: "蓝卡" },
  common: { badge: "自定义 · 白卡", name: "白卡" },
};

type Rarity = keyof typeof rarityDetails;

type Choice = {
  rarity: Rarity;
  title: string;
  text: string;
};

type Option = {
  title: string;
  text: string;
  tags: string[];
};

type Round = {
  label: string;
  question: string;
  icon: typeof ShieldCheck;
  recommended: Option & { reason: string };
  alternatives: [Option, Option];
  reroll: [Option, Option];
  example: string;
};

const rounds: Round[] = [
  {
    label: "触发拦截口径",
    question: "哪些退货应先拦截？",
    icon: ShieldCheck,
    recommended: {
      title: "金额或频次超阈即拦截",
      text: "单笔退款达到 500 元，或同一原单 24 小时内发起第 3 次退货申请时，暂停退款并送审。",
      reason: "利用原单和退款流水即可识别大额退货与拆单绕过。",
      tags: ["改造成本低", "防拆单"],
    },
    alternatives: [
      {
        title: "仅拦截大额退货",
        text: "单笔退款达到 500 元时送审。低于 500 元的退货沿用现有流程。",
        tags: ["上线快", "可能漏拦拆单"],
      },
      {
        title: "按门店设置拦截线",
        text: "总部可为直营店和加盟店分别设置金额与频次阈值。尚未配置时使用总部默认规则。",
        tags: ["适配不同门店", "需维护配置"],
      },
    ],
    reroll: [
      {
        title: "按门店累计退款额拦截",
        text: "同一门店 24 小时内累计退款达到 3,000 元时，当前及后续退货送审，满 24 小时后重新计算。",
        tags: ["识别集中退货", "高峰期可能误拦"],
      },
      {
        title: "仅拦截无原单退货",
        text: "无法关联原销售单时暂停退款并送审。能关联原单的退货沿用现有流程。",
        tags: ["校验简单", "缺少金额限制"],
      },
    ],
    example: "例如：无原单的退货一律拦截，其余单笔达到 800 元才送审。",
  },
  {
    label: "超阈值审批链路",
    question: "异常退货由谁审批？",
    icon: Workflow,
    recommended: {
      title: "店长审批，大额升级",
      text: "店长先核对原单与退货原因。退款达到 2,000 元时，再由区域经理复核。全部通过后方可退款。",
      reason: "店长可在现场核实，区域经理只需复核高风险单据。",
      tags: ["现场可核实", "大额双审"],
    },
    alternatives: [
      {
        title: "统一由店长审批",
        text: "所有拦截单都交由本店店长处理。店长通过后，收银员可继续退款。",
        tags: ["反馈快", "缺少跨级复核"],
      },
      {
        title: "统交区域经理审批",
        text: "门店提交证据后，由区域经理直接决定是否放行。审批通过后，收银员可继续退款。",
        tags: ["口径统一", "需等待区域响应"],
      },
    ],
    reroll: [
      {
        title: "值班经理审批并避嫌",
        text: "由当班值班经理核对退货。申请人自己是值班经理时，转交另一位值班经理。",
        tags: ["覆盖交接班", "需配置候补人"],
      },
      {
        title: "高额退货由财务终审",
        text: "店长先审，达到 2,000 元的退货再交财务复核实际付款记录，通过后继续退款。",
        tags: ["核对资金流水", "依赖财务响应"],
      },
    ],
    example: "例如：由值班经理审批，申请人与审批人必须是不同账号。",
  },
  {
    label: "异常库存处理方式",
    question: "审批中的退货商品怎么处理？",
    icon: Warehouse,
    recommended: {
      title: "暂存待检，退款后入库",
      text: "实物单独暂存。退款成功后，由验收员按质检结果转入可售库存或报损。驳回时取消待检记录。",
      reason: "待审商品不会提前上架，同时保留实物交接记录。",
      tags: ["库存准确", "可追踪实物"],
    },
    alternatives: [
      {
        title: "审批完成后再登记",
        text: "等待审批并完成退款后，再创建退货入库任务。审批期间由门店线下保管实物。",
        tags: ["操作简单", "暂存不可追踪"],
      },
      {
        title: "先入隔离库再质检",
        text: "申请时记入不可售库存。退款成功且检验通过后再转可售库存，驳回时冲销隔离入库单。",
        tags: ["实物实时可见", "需支持库存冲销"],
      },
    ],
    reroll: [
      {
        title: "拍照暂存并登记交接",
        text: "收银员记录商品照片和暂存位置。退款通过后生成验收任务，驳回则关闭暂存记录。",
        tags: ["交接可查", "增加登记步骤"],
      },
      {
        title: "按商品类型区分暂存",
        text: "常温商品暂存待审，冷链商品移入冷藏待检区。退款成功后统一验收。",
        tags: ["保留冷链", "区分暂存区域"],
      },
    ],
    example: "例如：鲜食直接进入报损待确认区，包装完好的商品退款后再验收入库。",
  },
  {
    label: "通知与审计留痕",
    question: "谁需要收到通知，系统要记什么？",
    icon: BellRing,
    recommended: {
      title: "按节点通知，全程留痕",
      text: "拦截时通知当前审批人，审批完成后通知发起人。审计记录原单号、规则命中项、退款金额、各节点操作者与处理时间。",
      reason: "只在需要处理时推送，后续可按原单追溯每个决定。",
      tags: ["通知精准", "全链可查"],
    },
    alternatives: [
      {
        title: "使用站内待办和结果通知",
        text: "审批人通过站内待办处理，发起人收到站内结果消息。审计记录命中规则、处理人和时间。",
        tags: ["无需外部对接", "消息触达较弱"],
      },
      {
        title: "异常升级时推送群消息",
        text: "普通单使用站内待办。超过 30 分钟未处理时提醒区域督导，并记录审批意见和提醒时间。",
        tags: ["减少漏审", "需配置通知群"],
      },
    ],
    reroll: [
      {
        title: "按班次汇总已完成退货",
        text: "待审事项即时通知审批人，审批结果按班次汇总给门店主管。系统记录原单、退款额和审批意见。",
        tags: ["减少消息打扰", "结果反馈有延迟"],
      },
      {
        title: "挂起时逐级催办",
        text: "提交后通知当前审批人。20 分钟未处理时催办，再过 20 分钟则通知区域经理并保留催办记录。",
        tags: ["催办可追溯", "消息频次较高"],
      },
    ],
    example: "例如：晚班超过 20 分钟未审批时通知值班督导，并记录已读时间。",
  },
];

type CollectedChoice = Choice & { receipt: number };
type Phase = "dealing" | "ready" | "collecting" | "discarding";
type AudioOutput = { context: AudioContext; volume: GainNode };
type Cue = "deal" | "epic" | "rare" | "common" | "complete";

const dealTime = 810;
const collectTime = 520;
const fastPace = 0.56;
const rerollLimit = 2;
const particles = [[0, -94], [55, -78], [91, -30], [86, 35], [53, 75], [0, 92], [-58, 73], [-92, 28], [-88, -34], [-52, -74]];
const cues = {
  epic: [523.25, 659.25, 783.99],
  rare: [587.33, 880],
  common: [659.25, 987.77],
  complete: [392, 523.25, 659.25, 783.99],
};

function motionDelay(duration: number) {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;
}

function playCue({ context, volume }: AudioOutput, cue: Cue, pace: number) {
  const now = context.currentTime;

  function tone(frequency: number, start: number, duration: number, level: number) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.001, start);
    envelope.gain.exponentialRampToValueAtTime(level, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(envelope).connect(volume);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  if (cue !== "deal") {
    cues[cue].forEach((frequency, index) => {
      tone(frequency, now + index * (cue === "complete" ? 0.068 : 0.027), 0.21, 0.048);
    });
    return;
  }

  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.075), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  for (let index = 0; index < 4; index++) {
    const start = now + (index * 52 * pace) / 1000;
    const brush = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    brush.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1850, start);
    filter.frequency.exponentialRampToValueAtTime(640, start + 0.065);
    envelope.gain.setValueAtTime(0.001, start);
    envelope.gain.exponentialRampToValueAtTime(0.08, start + 0.018);
    envelope.gain.exponentialRampToValueAtTime(0.001, start + 0.072);
    brush.connect(filter).connect(envelope).connect(volume);
    brush.start(start);
    tone(850 + index * 110, now + ((490 + index * 52) * pace) / 1000, 0.075, 0.026);
  }
}

function CardBack() {
  return (
    <div aria-hidden="true" className={styles.back}>
      <span className={styles.backMark}><Layers size={29} strokeWidth={1.4} /></span>
      <span className={styles.backDot} />
    </div>
  );
}

function resetTilt(card: HTMLElement) {
  delete card.dataset.aim;
  for (const variable of ["--rx", "--ry", "--mx", "--my"]) card.style.removeProperty(variable);
}

function CardMotion({ children, index, rarity, picking, editing, interactive }: {
  children: ReactNode;
  index: number;
  rarity: Rarity;
  picking: boolean;
  editing: boolean;
  interactive: boolean;
}) {
  function aim(event: PointerEvent<HTMLDivElement>) {
    if (!interactive || editing || event.pointerType === "touch" ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const card = event.currentTarget;
    const rect = card.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    card.dataset.aim = "true";
    card.style.setProperty("--rx", `${(0.5 - y) * 12}deg`);
    card.style.setProperty("--ry", `${(x - 0.5) * 12}deg`);
    card.style.setProperty("--mx", `${x * 100}%`);
    card.style.setProperty("--my", `${y * 100}%`);
  }

  return (
    <div className={styles.deal} data-card={index} data-rarity={rarity}
      data-picking={picking} data-editing={editing}
      onPointerMove={aim} onPointerLeave={(event) => resetTilt(event.currentTarget)}>
      <div className={styles.travel}>
        <div className={styles.tilt}>
          <div className={styles.flipper}>
            <CardBack />
            {children}
          </div>
        </div>
      </div>
      {rarity === "epic" && <span className={styles.revealRing} aria-hidden="true" />}
      {picking && (
        <span className={styles.burst} aria-hidden="true">
          {particles.map(([x, y], i) => (
            <i key={i} style={{ "--particle-x": `${x}px`, "--particle-y": `${y}px` } as CSSProperties} />
          ))}
        </span>
      )}
    </div>
  );
}

function CardHeader({ rarity, index }: { rarity: Rarity; index: number }) {
  return (
    <span className={styles.cardTop}>
      <span className={styles.badge}>
        {rarity === "epic" && <Sparkles size={13} aria-hidden="true" />}
        {rarityDetails[rarity].badge}
      </span>
      <kbd aria-hidden="true">{index + 1}</kbd>
    </span>
  );
}

export function ClarifyRoguelikeDemo() {
  const [deck, setDeck] = useState<(CollectedChoice | null)[]>(() => rounds.map(() => null));
  const [roundIndex, setRoundIndex] = useState(0);
  const [handVersion, setHandVersion] = useState(0);
  const [phase, setPhase] = useState<Phase>("dealing");
  const [pending, setPending] = useState<number | null>(null);
  const [fast, setFast] = useState(false);
  const [rerolls, setRerolls] = useState(rerollLimit);
  const [variants, setVariants] = useState<boolean[]>(() => rounds.map(() => false));
  const [muted, setMuted] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<number | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | null>(null);
  const receipt = useRef(0);
  const audio = useRef<AudioOutput | null>(null);
  const hand = useRef<HTMLDivElement>(null);
  const dealer = useRef<HTMLSpanElement>(null);
  const slots = useRef<HTMLOListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const moveFocus = useRef(false);

  const round: Round | undefined = rounds[roundIndex];
  const count = deck.filter(Boolean).length;
  const selected = deck[roundIndex];
  const options = round ? [round.recommended, ...(variants[roundIndex] ? round.reroll : round.alternatives)] : [];
  const interactive = Boolean(round) && phase === "ready" && !fast;
  const busy = fast || phase === "collecting" || phase === "discarding";

  const goTo = useCallback((index: number, focus = true) => {
    moveFocus.current = focus;
    setRoundIndex(index);
    setHandVersion((version) => version + 1);
    setPhase("dealing");
    setCustomOpen(false);
    setDraft("");
    setPreview(null);
    setCopyStatus("idle");
  }, []);

  const play = useCallback((cue: Cue, pace = 1) => {
    if (audio.current && audio.current.volume.gain.value > 0) playCue(audio.current, cue, pace);
  }, []);

  function toggleSound() {
    const next = !muted;
    setMuted(next);
    if (audio.current) {
      audio.current.volume.gain.value = next ? 0 : 0.65;
      if (!next) play("common");
    }
  }

  function restart() {
    setDeck(rounds.map(() => null));
    setRerolls(rerollLimit);
    setVariants(rounds.map(() => false));
    goTo(0);
  }

  function speedrun() {
    setFast(true);
    goTo(0, false);
  }

  const collect = useCallback((choice: Choice, cardIndex: number) => {
    if (timer.current !== null) return;

    const card = hand.current?.querySelector<HTMLElement>(`[data-card="${cardIndex}"]`);
    const slot = slots.current?.children[roundIndex];
    if (card && slot) {
      const from = card.getBoundingClientRect();
      const to = slot.getBoundingClientRect();
      card.style.setProperty("--collect-x", `${to.left + to.width / 2 - from.left - from.width / 2}px`);
      card.style.setProperty("--collect-y", `${to.top + to.height / 2 - from.top - from.height / 2}px`);
    }

    play(choice.rarity);
    setPending(cardIndex);
    setPhase("collecting");
    setPreview(null);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      const nextDeck = deck.map((entry, index) => index === roundIndex ? { ...choice, receipt: ++receipt.current } : entry);
      const done = fast ? roundIndex === rounds.length - 1 : nextDeck.every(Boolean);
      setDeck(nextDeck);
      setPending(null);

      if (done) {
        play("complete");
        setFast(false);
        goTo(rounds.length);
      } else {
        goTo(roundIndex + 1, !fast);
      }
    }, motionDelay(collectTime * (fast ? fastPace : 1)));
  }, [deck, fast, goTo, play, roundIndex]);

  function reroll() {
    if (!interactive || rerolls === 0 || timer.current !== null) return;

    setRerolls((remaining) => remaining - 1);
    setPreview(null);
    setPhase("discarding");
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setVariants((groups) => groups.map((group, index) => index === roundIndex ? !group : group));
      goTo(roundIndex);
    }, motionDelay(330));
  }

  function pickOption(index: number) {
    const option = options[index];
    if (interactive && option) {
      collect({ rarity: index === 0 ? "epic" : "rare", title: option.title, text: option.text }, index);
    }
  }

  function openCustom() {
    if (!interactive) return;
    if (customOpen) {
      textarea.current?.focus();
      return;
    }

    const card = hand.current?.querySelector<HTMLElement>('[data-card="3"]');
    if (card) resetTilt(card);
    setDraft(selected?.rarity === "common" ? selected.text : "");
    setCustomOpen(true);
  }

  function submitCustom() {
    const text = draft.trim();
    if (interactive && text) collect({ rarity: "common", title: "自定义规则", text }, 3);
  }

  async function copyNotes() {
    const notes = deck.flatMap((choice, index) => choice ? [
      `${index + 1}. ${rounds[index].label}｜${choice.title}\n   ${choice.text.replaceAll("\n", "\n   ")}`,
    ] : []);
    try {
      await navigator.clipboard.writeText([caseTitle, "澄清纪要", ...notes].join("\n\n"));
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  useLayoutEffect(() => {
    if (!hand.current || !dealer.current) return;

    const currentHand = hand.current;
    const origin = dealer.current;
    function positionCards() {
      const start = origin.getBoundingClientRect();
      currentHand.querySelectorAll<HTMLElement>("[data-card]").forEach((card) => {
        const end = card.getBoundingClientRect();
        card.style.setProperty("--deal-x", `${start.left + start.width / 2 - end.left - end.width / 2}px`);
        card.style.setProperty("--deal-y", `${start.top + start.height / 2 - end.top - end.height / 2}px`);
      });
    }
    positionCards();
    window.addEventListener("resize", positionCards);
    return () => window.removeEventListener("resize", positionCards);
  }, [handVersion]);

  useEffect(() => {
    function unlockAudio() {
      if (!window.AudioContext) return;
      if (!audio.current) {
        const context = new AudioContext();
        const volume = context.createGain();
        volume.gain.value = 0.65;
        volume.connect(context.destination);
        audio.current = { context, volume };
      }
      const { context } = audio.current;
      if (context.state === "suspended") void context.resume().catch(() => {});
    }

    window.addEventListener("pointerdown", unlockAudio, true);
    window.addEventListener("keydown", unlockAudio, true);
    return () => {
      window.removeEventListener("pointerdown", unlockAudio, true);
      window.removeEventListener("keydown", unlockAudio, true);
      if (audio.current) {
        void audio.current.context.close().catch(() => {});
        audio.current = null;
      }
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!round || phase !== "dealing") return;
    const pace = fast ? fastPace : 1;
    play("deal", pace);
    const timeout = window.setTimeout(() => {
      if (fast) {
        const { title, text } = round.recommended;
        collect({ rarity: "epic", title, text }, 0);
      } else {
        setPhase("ready");
      }
    }, motionDelay(dealTime * pace));
    return () => window.clearTimeout(timeout);
  }, [collect, fast, handVersion, phase, play, round]);

  useEffect(() => {
    if (moveFocus.current) {
      heading.current?.focus();
      moveFocus.current = false;
    }
  }, [handVersion]);

  useEffect(() => {
    if (customOpen) textarea.current?.focus();
  }, [customOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!interactive || event.defaultPrevented || event.repeat || event.isComposing ||
          event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;

      const target = event.target;
      if (target instanceof HTMLElement &&
          (target.isContentEditable || target.closest("input, textarea, select, [role='textbox']"))) return;
      if (!/^[1-4]$/.test(event.key)) return;

      event.preventDefault();
      const index = Number(event.key) - 1;
      if (index === 3) openCustom();
      else pickOption(index);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <main className={styles.demo}>
      <div className={styles.shell}>
        <header className={`${styles.glass} ${styles.hud}`}>
          <div className={styles.topbar}>
            <div className={styles.brand}>
              <span className={styles.brandIcon}><Layers size={18} aria-hidden="true" /></span>
              AI 需求澄清
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.control} disabled={roundIndex === 0 || busy}
                onClick={() => goTo(roundIndex - 1)}>
                <ArrowLeft size={15} aria-hidden="true" />返回上一轮
              </button>
              <button type="button" className={styles.control} disabled={busy} onClick={restart}>
                <RotateCcw size={15} aria-hidden="true" />重新开局
              </button>
              <button type="button" className={`${styles.control} ${styles.sound}`} aria-label="静音"
                aria-pressed={muted} title={muted ? "开启声音" : "静音"} onClick={toggleSound}>
                {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              </button>
              <button type="button" className={`${styles.control} ${styles.primary}`}
                disabled={busy || (!round && deck.every((choice) => choice?.rarity === "epic"))}
                title="将四轮都设为 AI 推荐方案" onClick={speedrun}>
                <Zap size={15} aria-hidden="true" />{fast ? "正在收集 AI 紫卡…" : "一键全选 AI 紫卡（速通）"}
              </button>
            </div>
          </div>

          <div className={styles.caseRow}>
            <div>
              <p className={styles.eyebrow}>需求案例</p>
              <h1 className={styles.caseTitle}>{caseTitle}</h1>
              <p className={styles.caseText}>给门店收银加一道防线。拦截可疑退货，再明确谁能放行、货怎么处理、记录留在哪里。</p>
            </div>
            <div className={`${styles.glass} ${styles.progress}`}>
              <div className={styles.progressLabel}>
                <span className={styles.eyebrow}>澄清进度</span>
                <strong>{round ? `第 ${roundIndex + 1} / ${rounds.length} 轮` : "四轮已完成"}</strong>
              </div>
              <div className={styles.progressBar} role="progressbar" aria-label="澄清进度"
                aria-valuemin={0} aria-valuemax={rounds.length} aria-valuenow={count}
                aria-valuetext={`已确定 ${count} / ${rounds.length} 项`}>
                {rounds.map(({ label }, index) => (
                  <span key={label} data-rarity={deck[index]?.rarity} data-current={index === roundIndex} />
                ))}
              </div>
            </div>
          </div>

          <div className={styles.deck}>
            <div className={styles.deckLabel}>
              <Layers size={15} aria-hidden="true" />已收集牌组
              <strong>{count} / {rounds.length}</strong>
            </div>
            <ol className={styles.slots} ref={slots}>
              {rounds.map(({ label }, index) => {
                const choice = deck[index];
                return (
                  <li key={label} className={styles.slot}>
                    <button key={choice?.receipt} className={styles.slotButton} type="button" disabled={!choice || busy}
                      aria-label={choice ? `${label}，${rarityDetails[choice.rarity].name}，${choice.title}` : `${label}，待选择`}
                      aria-expanded={choice ? preview === index : undefined}
                      aria-controls={choice ? `clarify-preview-${index}` : undefined}
                      onClick={() => setPreview(preview === index ? null : index)}
                      onKeyDown={(event) => { if (event.key === "Escape") setPreview(null); }}
                      data-rarity={choice?.rarity}>
                      <span className={styles.dot} />
                      {label}
                    </button>
                    {choice && (
                      <div id={`clarify-preview-${index}`} className={`${styles.glass} ${styles.preview}`}
                        data-open={preview === index}>
                        <strong>{choice.title}</strong>
                        <p>{choice.text}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </header>

        {round ? (
          <section className={styles.stage} aria-labelledby="clarify-round-heading">
            <div className={styles.stageHeader}>
              <div>
                <p className={styles.eyebrow}><round.icon size={15} aria-hidden="true" />{round.label}</p>
                <h2 id="clarify-round-heading" ref={heading} tabIndex={-1}>{round.question}</h2>
              </div>
              <div className={styles.stageActions}>
                <p className={styles.shortcuts}>按 <kbd>1</kbd>–<kbd>4</kbd> 快选</p>
                <button type="button" className={styles.control} disabled={!interactive || rerolls === 0}
                  aria-label={`换一批，剩余 ${rerolls} 次`} onClick={reroll}>
                  <Shuffle size={15} aria-hidden="true" />换一批 <span className={styles.rerollCount}>{rerolls} / {rerollLimit}</span>
                </button>
              </div>
            </div>

            <div className={styles.hand} ref={hand} key={handVersion} data-phase={phase}
              style={{ "--pace": fast ? fastPace : 1 } as CSSProperties}
              aria-busy={phase !== "ready"}>
              {options.map((option, index) => {
                const rarity = index === 0 ? "epic" : "rare";
                const Icon = index === 0 ? Sparkles : index === 1 ? ShieldCheck : Workflow;
                const isSelected = pending === index || (pending === null && selected?.title === option.title);
                return (
                  <CardMotion key={option.title} index={index} rarity={rarity} interactive={interactive}
                    picking={pending === index} editing={false}>
                    <button type="button" className={styles.card} data-selected={isSelected}
                      disabled={!interactive} onClick={() => pickOption(index)}
                      aria-keyshortcuts={String(index + 1)}
                      aria-label={`${option.title}，${rarityDetails[rarity].badge}${isSelected ? "，已收录" : ""}`}>
                      <CardHeader rarity={rarity} index={index} />
                      <span className={styles.cardIcon}><Icon size={23} strokeWidth={1.6} aria-hidden="true" /></span>
                      <span className={styles.cardTitle}>{option.title}</span>
                      <span className={styles.cardText}>{option.text}</span>
                      {index === 0 && <span className={styles.reason}><strong>推荐理由</strong>{round.recommended.reason}</span>}
                      <span className={styles.cardBottom}>
                        <span className={styles.tags}>{option.tags.map((tag) => <span key={tag}>{tag}</span>)}</span>
                        <span className={styles.cardAction}>
                          {isSelected ? <><Check size={15} aria-hidden="true" />已收录</> :
                            <>选择方案<ArrowRight size={15} aria-hidden="true" /></>}
                        </span>
                      </span>
                    </button>
                  </CardMotion>
                );
              })}
              <CardMotion index={3} rarity="common" interactive={interactive} picking={pending === 3} editing={customOpen}>
                {customOpen ? (
                  <form className={styles.card} data-selected={pending === 3}
                    onSubmit={(event) => { event.preventDefault(); submitCustom(); }}>
                    <CardHeader rarity="common" index={3} />
                    <label htmlFor="clarify-custom-rule" className={styles.cardTitle}>填写你的规则</label>
                    <textarea id="clarify-custom-rule" ref={textarea} value={draft} disabled={!interactive}
                      placeholder={round.example} aria-describedby="clarify-custom-hint"
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          submitCustom();
                        }
                      }} />
                    <p id="clarify-custom-hint" className={styles.hint}>Cmd / Ctrl + Enter 提交</p>
                    <button type="submit" className={`${styles.control} ${styles.primary} ${styles.confirm}`}
                      disabled={!draft.trim() || !interactive} aria-keyshortcuts="Meta+Enter Control+Enter">
                      {pending === 3 ? <><Check size={16} aria-hidden="true" />已收录</> : "确认收卡"}
                    </button>
                  </form>
                ) : (
                  <button type="button" className={styles.card}
                    data-selected={selected?.rarity === "common"} disabled={!interactive}
                    aria-keyshortcuts="4" onClick={openCustom}>
                    <CardHeader rarity="common" index={3} />
                    <span className={styles.cardIcon}><PencilLine size={23} strokeWidth={1.6} aria-hidden="true" /></span>
                    <span className={styles.cardTitle}>填写你的规则</span>
                    <span className={styles.cardText}>{selected?.rarity === "common" ? selected.text : round.example}</span>
                    <span className={styles.cardBottom}>
                      <span className={styles.cardAction}>
                        {selected?.rarity === "common" ? "修改规则" : "编辑规则"}<ArrowRight size={15} aria-hidden="true" />
                      </span>
                    </span>
                  </button>
                )}
              </CardMotion>
              <span className={styles.dealer} ref={dealer} aria-hidden="true"><Layers size={15} strokeWidth={1.5} /></span>
            </div>
          </section>
        ) : (
          <section className={`${styles.glass} ${styles.summary}`} aria-labelledby="clarify-summary-heading">
            <div className={styles.stageHeader}>
              <div>
                <h2 id="clarify-summary-heading" ref={heading} tabIndex={-1}>需求构筑完成</h2>
                <p className={styles.caseText}>已确定全部四项规则。点击任意一条，可返回对应轮次修改。</p>
              </div>
              <ul className={styles.stats} aria-label="稀有度统计">
                {(Object.keys(rarityDetails) as Rarity[]).map((rarity) => (
                  <li key={rarity} data-rarity={rarity}>
                    <span className={styles.dot} />{rarityDetails[rarity].name}
                    <strong>{deck.filter((choice) => choice?.rarity === rarity).length}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <ol className={styles.conclusions}>
              {deck.map((choice, index) => choice && (
                <li key={rounds[index].label} data-rarity={choice.rarity}>
                  <div className={styles.summaryFlip}>
                    <CardBack />
                    <button type="button" className={styles.conclusion} onClick={() => goTo(index)}>
                      <span className={styles.conclusionContent}>
                        <span className={styles.conclusionLabel}>
                          <span className={styles.dot} />{rounds[index].label} · {rarityDetails[choice.rarity].name}
                        </span>
                        <strong>{choice.title}</strong>
                        <span className={styles.cardText}>{choice.text}</span>
                      </span>
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            <div className={styles.summaryFooter}>
              <button type="button" className={styles.control} onClick={restart}>
                <RotateCcw size={15} aria-hidden="true" />再来一局
              </button>
              <div className={styles.actions}>
                <span className={styles.hint} role="status">
                  {copyStatus === "copied" && "澄清纪要已复制"}
                  {copyStatus === "failed" && "复制失败，请重试"}
                </span>
                <button type="button" className={`${styles.control} ${styles.primary}`} onClick={copyNotes}>
                  {copyStatus === "copied" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                  {copyStatus === "copied" ? "已复制" : "复制澄清纪要"}
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
