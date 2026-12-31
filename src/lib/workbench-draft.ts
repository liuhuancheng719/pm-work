import { LEGACY_LOCAL_KNOWLEDGE_BASE_ID } from "@/types/workbench";
import type {
  ClarificationAnswer,
  CodeMatchItem,
  PrdChainMetrics,
  PrdReviewIssue,
  PrdReviewRound,
  PrdReviewSeverity,
  PrototypeCaptureItem,
  RequirementAttachment,
  ScreenshotItem,
  WorkflowState,
  WorkflowStep,
} from "@/types/workbench";

export const DRAFT_STORAGE_KEY = "pm-workbench-draft-v1";
export const LANDING_SEEN_KEY = "pm-workbench-landing-seen-v1";
export const HISTORY_UNREAD_KEY = "pm-workbench-history-unread-v1";

const MAX_DRAFT_CHARS = 3_200_000;
const DEFAULT_WORKFLOW_TITLE = "新需求方案";
const GENERIC_TITLES = new Set([
  "新需求方案",
  "需求 prd",
  "需求prd",
  "prd",
  "未命名需求",
]);

export function createInitialState(): WorkflowState {
  return {
    title: "",
    historyId: "",
    poolId: "",
    currentStep: 1,
    requirement: "",
    requirementFiles: [],
    clarification: null,
    enabledMcpIds: [],
    enableCodeMatch: false,
    codeDir: "",
    codeMatchResult: null,
    enabledKnowledgeBaseIds: [],
    enableLocalKnowledge: false,
    localKnowledgeMatchResult: null,
    supplementedRequirement: "",
    flowchartMermaid: "",
    flowchartImageDataUrl: "",
    flowchartHtmlUrl: "",
    flowchartRequirement: "",
    flowchartFeedback: "",
    flowchartHistory: [],
    flowchartConfirmed: false,
    selectedScreenshots: [],
    prototypeHtml: "",
    prototypePreviewUrl: "",
    prototypeCaptures: [],
    prototypeDescription: "",
    prototypeEditPrompt: "",
    prototypeHistory: [],
    prototypeConfirmed: false,
    prdMarkdown: "",
    prdReviewRounds: [],
    prdGateRounds: [],
  };
}

export function resolveRequirementTitle(
  title: string,
  requirement: string,
  prdMarkdown?: string
): string {
  const custom = title.trim();
  if (custom && !GENERIC_TITLES.has(custom.toLowerCase())) {
    return custom.slice(0, 80);
  }
  if (prdMarkdown) {
    const headingMatch = prdMarkdown.match(/^\s*#\s+(.+?)\s*$/m);
    const heading = headingMatch?.[1]?.replace(/[*`#]/g, "").trim();
    if (heading && !GENERIC_TITLES.has(heading.toLowerCase())) {
      return heading.slice(0, 80);
    }
  }
  const firstLine = requirement
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) {
    return firstLine.length > 24 ? `${firstLine.slice(0, 24)}…` : firstLine;
  }
  return "未命名需求";
}

interface StoredWorkbenchDraft extends WorkflowState {
  _droppedLargeMedia?: boolean;
  poolSnapshotFingerprint?: string;
}

export interface LoadWorkbenchDraftResult {
  state: WorkflowState;
  restored: boolean;
  droppedLargeMedia: boolean;
  poolSnapshotFingerprint?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asWorkflowStep(value: unknown, fallback: WorkflowStep): WorkflowStep {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : fallback;
}

function parseClarification(
  value: unknown,
  fallback: WorkflowState["clarification"]
): WorkflowState["clarification"] {
  if (value === null) return null;
  if (!isRecord(value)) return fallback;
  if (typeof value.requirement !== "string" || !Array.isArray(value.rounds)) {
    return fallback;
  }

  const rounds: ClarificationAnswer[][] = [];
  for (const rawRound of value.rounds) {
    if (!Array.isArray(rawRound)) continue;
    const round: ClarificationAnswer[] = [];
    for (const rawItem of rawRound) {
      if (!isRecord(rawItem) || typeof rawItem.question !== "string") continue;
      const item: ClarificationAnswer = {
        question: rawItem.question,
        answer: typeof rawItem.answer === "string" ? rawItem.answer : "",
      };
      if (Array.isArray(rawItem.options)) {
        const cleanOptions = rawItem.options.filter(
          (opt): opt is string => typeof opt === "string" && opt.trim().length > 0
        );
        if (cleanOptions.length > 0) {
          item.options = cleanOptions;
        }
      }
      if (typeof rawItem.skipped === "boolean") {
        item.skipped = rawItem.skipped;
      }
      round.push(item);
    }
    if (round.length > 0) {
      rounds.push(round);
    }
  }

  return {
    requirement: value.requirement,
    rounds,
    complete: asBoolean(value.complete, false),
  };
}

function parseMatchItems(value: unknown[]): CodeMatchItem[] {
  const matches: CodeMatchItem[] = [];
  for (const rawMatch of value) {
    if (
      isRecord(rawMatch) &&
      typeof rawMatch.filePath === "string" &&
      typeof rawMatch.snippet === "string" &&
      typeof rawMatch.score === "number" &&
      Number.isFinite(rawMatch.score)
    ) {
      matches.push({
        filePath: rawMatch.filePath,
        snippet: rawMatch.snippet,
        score: rawMatch.score,
      });
    }
  }
  return matches;
}

function parseCodeMatchResult(
  value: unknown,
  fallback: WorkflowState["codeMatchResult"]
): WorkflowState["codeMatchResult"] {
  if (value === null) return null;
  if (!isRecord(value)) return fallback;
  if (
    typeof value.requirement !== "string" ||
    typeof value.codeDir !== "string" ||
    !Array.isArray(value.matches)
  ) {
    return fallback;
  }

  return {
    requirement: value.requirement,
    codeDir: value.codeDir,
    matches: parseMatchItems(value.matches),
  };
}

function parseLocalKnowledgeMatchResult(
  value: unknown,
  fallback: WorkflowState["localKnowledgeMatchResult"]
): WorkflowState["localKnowledgeMatchResult"] {
  if (value === null) return null;
  if (!isRecord(value)) return fallback;
  if (
    typeof value.requirement !== "string" ||
    typeof value.dir !== "string" ||
    !Array.isArray(value.matches) ||
    (value.title !== undefined && typeof value.title !== "string")
  ) {
    return fallback;
  }

  return {
    requirement: value.requirement,
    dir: value.dir,
    matches: parseMatchItems(value.matches),
    ...(value.title === undefined ? {} : { title: value.title }),
  };
}

function parseFlowchartHistory(
  value: unknown,
  fallback: WorkflowState["flowchartHistory"]
): WorkflowState["flowchartHistory"] {
  if (!Array.isArray(value)) return fallback;
  const items: WorkflowState["flowchartHistory"] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      typeof entry.round === "number" &&
      Number.isFinite(entry.round) &&
      typeof entry.note === "string" &&
      typeof entry.time === "string"
    ) {
      items.push({
        round: entry.round,
        note: entry.note,
        time: entry.time,
      });
    }
  }
  return items;
}

function parseScreenshots(
  value: unknown,
  fallback: WorkflowState["selectedScreenshots"]
): WorkflowState["selectedScreenshots"] {
  if (!Array.isArray(value)) return fallback;
  const items: (ScreenshotItem & { figure: number; size: number })[] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      typeof entry.id === "string" &&
      typeof entry.name === "string" &&
      (entry.source === "upload" || entry.source === "kb") &&
      typeof entry.previewUrl === "string" &&
      typeof entry.figure === "number" &&
      Number.isFinite(entry.figure) &&
      typeof entry.size === "number" &&
      Number.isFinite(entry.size)
    ) {
      const item: ScreenshotItem & { figure: number; size: number } = {
        id: entry.id,
        name: entry.name,
        source: entry.source,
        previewUrl: entry.previewUrl,
        figure: entry.figure,
        size: entry.size,
      };
      if (typeof entry.localPath === "string") {
        item.localPath = entry.localPath;
      }
      if (typeof entry.score === "number" && Number.isFinite(entry.score)) {
        item.score = entry.score;
      }
      items.push(item);
    }
  }
  return items;
}

function parsePrototypeCaptures(
  value: unknown,
  fallback: PrototypeCaptureItem[]
): PrototypeCaptureItem[] {
  if (!Array.isArray(value)) return fallback;
  const items: PrototypeCaptureItem[] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      typeof entry.id === "string" &&
      typeof entry.title === "string" &&
      typeof entry.note === "string" &&
      typeof entry.dataUrl === "string"
    ) {
      items.push({
        id: entry.id,
        title: entry.title,
        note: entry.note,
        dataUrl: entry.dataUrl,
      });
    }
  }
  return items;
}

function asReviewSeverity(value: unknown): PrdReviewSeverity {
  return value === "high" || value === "medium" || value === "low" ? value : "medium";
}

function parsePrdReviewRounds(
  value: unknown,
  fallback: PrdReviewRound[] | undefined
): PrdReviewRound[] {
  if (!Array.isArray(value)) return fallback ?? [];
  const rounds: PrdReviewRound[] = [];
  for (const rawRound of value) {
    if (
      !isRecord(rawRound) ||
      typeof rawRound.round !== "number" ||
      !Number.isFinite(rawRound.round) ||
      !Array.isArray(rawRound.issues)
    ) {
      continue;
    }
    const issues: PrdReviewIssue[] = [];
    for (const rawIssue of rawRound.issues) {
      if (
        !isRecord(rawIssue) ||
        typeof rawIssue.id !== "string" ||
        typeof rawIssue.issue !== "string"
      ) {
        continue;
      }
      const rawFixOptions = Array.isArray(rawIssue.fixOptions)
        ? rawIssue.fixOptions
            .filter(
              (opt): opt is Record<string, unknown> =>
                isRecord(opt) &&
                typeof opt.id === "string" &&
                typeof opt.label === "string" &&
                typeof opt.replacement === "string"
            )
            .map((opt) => ({
              id: opt.id as string,
              label: opt.label as string,
              ...(typeof opt.rationale === "string" ? { rationale: opt.rationale } : {}),
              ...(opt.recommended === true ? { recommended: true } : {}),
              mode: (opt.mode === "append" ? "append" : "replace") as "replace" | "append",
              ...(typeof opt.targetText === "string" ? { targetText: opt.targetText } : {}),
              replacement: opt.replacement as string,
            }))
        : undefined;
      issues.push({
        id: rawIssue.id,
        severity: asReviewSeverity(rawIssue.severity),
        section: typeof rawIssue.section === "string" ? rawIssue.section : "",
        anchorText: typeof rawIssue.anchorText === "string" ? rawIssue.anchorText : "",
        issue: rawIssue.issue,
        suggestion: typeof rawIssue.suggestion === "string" ? rawIssue.suggestion : "",
        resolved: typeof rawIssue.resolved === "boolean" ? rawIssue.resolved : false,
        ...(rawFixOptions && rawFixOptions.length > 0 ? { fixOptions: rawFixOptions } : {}),
        ...(typeof rawIssue.appliedFixId === "string" ? { appliedFixId: rawIssue.appliedFixId } : {}),
      });
    }
    const chainMetrics = isRecord(rawRound.chainMetrics)
      ? ({
          grade:
            rawRound.chainMetrics.grade === "S" ||
            rawRound.chainMetrics.grade === "M" ||
            rawRound.chainMetrics.grade === "L" ||
            rawRound.chainMetrics.grade === "XL"
              ? rawRound.chainMetrics.grade
              : "M",
          ...(typeof rawRound.chainMetrics.baseScore === "number"
            ? { baseScore: rawRound.chainMetrics.baseScore }
            : {}),
          p0Count:
            typeof rawRound.chainMetrics.p0Count === "number"
              ? rawRound.chainMetrics.p0Count
              : issues.filter((item) => item.severity === "high").length,
          p1Count:
            typeof rawRound.chainMetrics.p1Count === "number"
              ? rawRound.chainMetrics.p1Count
              : issues.filter((item) => item.severity === "medium").length,
          ...(rawRound.chainMetrics.completenessRating === "A" ||
          rawRound.chainMetrics.completenessRating === "B" ||
          rawRound.chainMetrics.completenessRating === "C" ||
          rawRound.chainMetrics.completenessRating === "D"
            ? { completenessRating: rawRound.chainMetrics.completenessRating }
            : {}),
          ...(typeof rawRound.chainMetrics.clarityDefects === "number"
            ? { clarityDefects: rawRound.chainMetrics.clarityDefects }
            : {}),
          ...(typeof rawRound.chainMetrics.logicConclusion === "string"
            ? { logicConclusion: rawRound.chainMetrics.logicConclusion }
            : {}),
          ...(typeof rawRound.chainMetrics.mappingRate === "string"
            ? { mappingRate: rawRound.chainMetrics.mappingRate }
            : {}),
          ...(typeof rawRound.chainMetrics.mappingPass === "boolean"
            ? { mappingPass: rawRound.chainMetrics.mappingPass }
            : {}),
          ...(Array.isArray(rawRound.chainMetrics.pitfallHits)
            ? {
                pitfallHits: rawRound.chainMetrics.pitfallHits.filter(
                  (item): item is string => typeof item === "string"
                ),
              }
            : {}),
        } satisfies PrdChainMetrics)
      : undefined;

    rounds.push({
      round: rawRound.round,
      summary: typeof rawRound.summary === "string" ? rawRound.summary : "",
      passed: asBoolean(rawRound.passed, issues.length === 0),
      issues,
      time: typeof rawRound.time === "string" ? rawRound.time : "",
      ...(chainMetrics ? { chainMetrics } : {}),
    });
  }
  return rounds;
}

function hasSubstantiveContent(state: WorkflowState, defaultTitle: string): boolean {
  const cleanTitle = state.title.trim();
  const hasCustomTitle =
    cleanTitle.length > 0 &&
    cleanTitle !== defaultTitle.trim() &&
    cleanTitle !== DEFAULT_WORKFLOW_TITLE;
  return Boolean(
    hasCustomTitle ||
      state.requirement.trim() ||
      state.flowchartMermaid.trim() ||
      state.prototypeHtml.trim() ||
      state.prototypePreviewUrl.trim() ||
      state.prototypeDescription.trim() ||
      state.prototypeCaptures.length > 0 ||
      state.selectedScreenshots.length > 0 ||
      state.prdMarkdown.trim() ||
      (state.clarification !== null && state.clarification.rounds.length > 0)
  );
}

function parseRequirementFiles(
  value: unknown,
  fallback: RequirementAttachment[]
): RequirementAttachment[] {
  if (!Array.isArray(value)) return fallback;
  const items: RequirementAttachment[] = [];
  for (const entry of value.slice(0, 10)) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    if (
      typeof raw.id === "string" &&
      typeof raw.name === "string" &&
      typeof raw.text === "string"
    ) {
      items.push({
        id: raw.id,
        name: raw.name,
        size: typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : 0,
        ext: typeof raw.ext === "string" ? raw.ext : "txt",
        text: raw.text,
      });
    }
  }
  return items;
}

export function hydrateWorkflowState(
  parsed: unknown,
  fallback: WorkflowState
): WorkflowState {
  if (!isRecord(parsed)) {
    return fallback;
  }
  const rawTitle = asString(parsed.title, fallback.title);
  const legacyKnowledgeBaseIds =
    parsed.enableLocalKnowledge === true
      ? [LEGACY_LOCAL_KNOWLEDGE_BASE_ID]
      : fallback.enabledKnowledgeBaseIds ?? [];
  const intakeTicketId =
    asString(parsed.intakeTicketId, fallback.intakeTicketId ?? "").trim() || undefined;
  return {
    title: rawTitle === DEFAULT_WORKFLOW_TITLE ? "" : rawTitle,
    historyId: asString(parsed.historyId, fallback.historyId),
    poolId: asString(parsed.poolId, fallback.poolId),
    ...(intakeTicketId ? { intakeTicketId } : {}),
    currentStep: asWorkflowStep(parsed.currentStep, fallback.currentStep),

    requirement: asString(parsed.requirement, fallback.requirement),
    requirementFiles: parseRequirementFiles(
      parsed.requirementFiles,
      fallback.requirementFiles ?? []
    ),
    clarification: parseClarification(parsed.clarification, fallback.clarification),
    enabledMcpIds: Array.isArray(parsed.enabledMcpIds)
      ? parsed.enabledMcpIds.filter((id): id is string => typeof id === "string")
      : fallback.enabledMcpIds ?? [],
    enableCodeMatch: asBoolean(parsed.enableCodeMatch, fallback.enableCodeMatch),
    codeDir: asString(parsed.codeDir, fallback.codeDir),
    codeMatchResult: parseCodeMatchResult(parsed.codeMatchResult, fallback.codeMatchResult),
    enabledKnowledgeBaseIds: Array.isArray(parsed.enabledKnowledgeBaseIds)
      ? parsed.enabledKnowledgeBaseIds.filter((id): id is string => typeof id === "string")
      : legacyKnowledgeBaseIds,
    enableLocalKnowledge: asBoolean(parsed.enableLocalKnowledge, fallback.enableLocalKnowledge ?? false),
    localKnowledgeMatchResult: parseLocalKnowledgeMatchResult(
      parsed.localKnowledgeMatchResult,
      fallback.localKnowledgeMatchResult ?? null
    ),
    supplementedRequirement: asString(
      parsed.supplementedRequirement,
      fallback.supplementedRequirement
    ),

    flowchartMermaid: asString(parsed.flowchartMermaid, fallback.flowchartMermaid),
    flowchartImageDataUrl: asString(
      parsed.flowchartImageDataUrl,
      fallback.flowchartImageDataUrl
    ),
    flowchartHtmlUrl: asString(parsed.flowchartHtmlUrl, fallback.flowchartHtmlUrl),
    flowchartRequirement: asString(parsed.flowchartRequirement, fallback.flowchartRequirement),
    flowchartFeedback: asString(parsed.flowchartFeedback, fallback.flowchartFeedback),
    flowchartHistory: parseFlowchartHistory(parsed.flowchartHistory, fallback.flowchartHistory),
    flowchartConfirmed: asBoolean(parsed.flowchartConfirmed, fallback.flowchartConfirmed),

    selectedScreenshots: parseScreenshots(
      parsed.selectedScreenshots,
      fallback.selectedScreenshots
    ),
    prototypeHtml: asString(parsed.prototypeHtml, fallback.prototypeHtml),
    prototypePreviewUrl: asString(parsed.prototypePreviewUrl, fallback.prototypePreviewUrl),
    prototypeCaptures: parsePrototypeCaptures(
      parsed.prototypeCaptures,
      fallback.prototypeCaptures
    ),
    prototypeDescription: asString(parsed.prototypeDescription, fallback.prototypeDescription),
    prototypeEditPrompt: asString(parsed.prototypeEditPrompt, fallback.prototypeEditPrompt),
    prototypeHistory: parseFlowchartHistory(
      parsed.prototypeHistory,
      fallback.prototypeHistory ?? []
    ),
    prototypeConfirmed: asBoolean(parsed.prototypeConfirmed, fallback.prototypeConfirmed),

    prdMarkdown: asString(parsed.prdMarkdown, fallback.prdMarkdown),
    prdReviewRounds: parsePrdReviewRounds(
      parsed.prdReviewRounds,
      fallback.prdReviewRounds
    ),
    prdGateRounds: parsePrdReviewRounds(
      parsed.prdGateRounds,
      fallback.prdGateRounds
    ),
    ...(typeof parsed.archivePrdOnComplete === "boolean"
      ? { archivePrdOnComplete: parsed.archivePrdOnComplete }
      : typeof fallback.archivePrdOnComplete === "boolean"
        ? { archivePrdOnComplete: fallback.archivePrdOnComplete }
        : {}),
  };
}

export function getWorkflowContentFingerprint(state: WorkflowState): string {
  // Normalize the same way as draft restoration so field order and defaults stay stable.
  const serialized = JSON.stringify({ ...hydrateWorkflowState(state, state), currentStep: 1 });
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash = Math.imul(hash ^ serialized.charCodeAt(index), 16777619);
  }
  return `${serialized.length}:${(hash >>> 0).toString(16)}`;
}

function parseDraftRecord(
  parsed: unknown,
  fallback: WorkflowState
): LoadWorkbenchDraftResult {
  if (!isRecord(parsed)) {
    return { state: fallback, restored: false, droppedLargeMedia: false };
  }

  const merged = hydrateWorkflowState(parsed, fallback);

  if (!hasSubstantiveContent(merged, fallback.title)) {
    return { state: fallback, restored: false, droppedLargeMedia: false };
  }

  return {
    state: merged,
    restored: true,
    droppedLargeMedia: parsed._droppedLargeMedia === true,
    poolSnapshotFingerprint: asString(parsed.poolSnapshotFingerprint, "") || undefined,
  };
}

export function loadWorkbenchDraft(fallback: WorkflowState): LoadWorkbenchDraftResult {
  if (typeof window === "undefined") {
    return { state: fallback, restored: false, droppedLargeMedia: false };
  }

  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) {
      return { state: fallback, restored: false, droppedLargeMedia: false };
    }

    const parsed: unknown = JSON.parse(raw);
    return parseDraftRecord(parsed, fallback);
  } catch {
    return { state: fallback, restored: false, droppedLargeMedia: false };
  }
}

export async function fetchServerWorkbenchDraft(
  fallback: WorkflowState,
  signal?: AbortSignal
): Promise<LoadWorkbenchDraftResult> {
  try {
    const res = await fetch("/api/draft", { cache: "no-store", signal });
    if (!res.ok) {
      return { state: fallback, restored: false, droppedLargeMedia: false };
    }
    const json = (await res.json()) as { draft?: unknown };
    return parseDraftRecord(json?.draft, fallback);
  } catch {
    return { state: fallback, restored: false, droppedLargeMedia: false };
  }
}

export async function saveServerWorkbenchDraft(
  state: WorkflowState,
  defaultTitle: string = DEFAULT_WORKFLOW_TITLE,
  poolSnapshotFingerprint?: string,
  options?: { keepalive?: boolean }
): Promise<boolean> {
  if (!hasSubstantiveContent(state, defaultTitle)) {
    await clearServerWorkbenchDraft(options);
    return true;
  }

  try {
    const payload: StoredWorkbenchDraft = {
      ...state,
      _droppedLargeMedia: false,
      poolSnapshotFingerprint: state.poolId ? poolSnapshotFingerprint || undefined : undefined,
    };
    const res = await fetch("/api/draft", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ draft: payload }),
      keepalive: options?.keepalive,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function clearServerWorkbenchDraft(options?: {
  keepalive?: boolean;
}): Promise<void> {
  try {
    await fetch("/api/draft", {
      method: "DELETE",
      keepalive: options?.keepalive,
    });
  } catch {
    // Ignore transient network errors when clearing draft
  }
}

export function saveWorkbenchDraft(
  state: WorkflowState,
  defaultTitle: string = DEFAULT_WORKFLOW_TITLE,
  poolSnapshotFingerprint?: string
): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  if (!hasSubstantiveContent(state, defaultTitle)) {
    clearWorkbenchDraft();
    return true;
  }

  try {
    const fullPayload: StoredWorkbenchDraft = {
      ...state,
      _droppedLargeMedia: false,
      poolSnapshotFingerprint: state.poolId ? poolSnapshotFingerprint || undefined : undefined,
    };
    const serialized = JSON.stringify(fullPayload);
    if (serialized.length <= MAX_DRAFT_CHARS) {
      try {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, serialized);
        return true;
      } catch {
        // Storage quota exceeded: fall through to degraded persistence.
      }
    }

    const degradedPayload: StoredWorkbenchDraft = {
      ...fullPayload,
      flowchartImageDataUrl: "",
      selectedScreenshots: [],
      prototypeCaptures: [],
      prototypeHtml: "",
      _droppedLargeMedia: true,
    };
    if (
      degradedPayload.poolSnapshotFingerprint &&
      degradedPayload.poolSnapshotFingerprint === getWorkflowContentFingerprint(state)
    ) {
      // Media omitted by local storage should not mark an unchanged pool snapshot as edited.
      degradedPayload.poolSnapshotFingerprint = getWorkflowContentFingerprint(degradedPayload);
    }
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(degradedPayload));
    return true;
  } catch {
    return false;
  }
}

export function clearWorkbenchDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

export function hasSeenLanding(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(LANDING_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markLandingSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANDING_SEEN_KEY, "1");
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

export function loadHistoryUnreadCount(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(HISTORY_UNREAD_KEY);
    const count = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(count) && count > 0 ? count : 0;
  } catch {
    return 0;
  }
}

export function saveHistoryUnreadCount(count: number): void {
  if (typeof window === "undefined") return;
  try {
    const safe = Math.max(0, Math.floor(count));
    if (safe === 0) {
      window.localStorage.removeItem(HISTORY_UNREAD_KEY);
    } else {
      window.localStorage.setItem(HISTORY_UNREAD_KEY, String(safe));
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}
