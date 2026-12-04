export type AgentCliId =
  | "codex"
  | "qoderclicn"
  | "qodercli"
  | "antigravity"
  | "codebuddy";

export type AgentReasoningEffort =
  | ""
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "ultra";

export interface AgentPreference {
  model: string;
  effort: AgentReasoningEffort;
}

export interface AgentModelOption {
  id: string;
  label: string;
  efforts?: AgentReasoningEffort[];
}

export interface AgentCliStatus {
  id: AgentCliId;
  name: string;
  description: string;
  binary: string;
  commandPreview: string;
  installed: boolean;
  resolvedPath?: string;
  version?: string;
  installCommand: string;
  loginCommand: string;
  installNote?: string;
  docsUrl: string;
  availableModels: AgentModelOption[];
  modelsHint?: string;
  supportedEfforts: AgentReasoningEffort[];
  supportsEffort: boolean;
  preference: AgentPreference;
}

export interface WorkbenchConfig {
  recentCodeDirs: string[];
  knowledgeSpaceId?: string;
  knowledgeApiKey?: string;
  knowledgeRepoCount?: number;
  localKnowledgeDir?: string;
  prdArchiveDir?: string;
  selectedAgentId?: AgentCliId | "";
  agentPreferences?: Partial<Record<AgentCliId, AgentPreference>>;
}

export interface PublicWorkbenchConfig {
  knowledgeConnected: boolean;
  knowledgeSpaceId: string;
  knowledgeApiKeyMasked: string;
  knowledgeRepoCount: number;
  localKnowledgeDir: string;
  prdArchiveDir: string;
  selectedAgentId: AgentCliId | "";
  agentReady: boolean;
}

export interface CodeMatchItem {
  filePath: string;
  snippet: string;
  score: number;
}

export interface ScreenshotItem {
  id: string;
  name: string;
  source: "upload" | "kb";
  /** For 'upload', data URL */
  previewUrl: string;
  localPath?: string;
  score?: number;
}

export type WorkflowStep = 1 | 2 | 3 | 4;

export type PromptField = "requirement" | "flowchartFeedback";

export interface ClarificationAnswer {
  question: string;
  answer: string;
  /** AI-suggested quick-pick options for faster answering */
  options?: string[];
  /** Whether user explicitly skipped this question */
  skipped?: boolean;
}

export interface PrototypeCaptureItem {
  id: string;
  title: string;
  note: string;
  dataUrl: string;
}

export interface AvailableMarker {
  id: string;
  label: string;
  src?: string;
  isFlowchart?: boolean;
}

export interface PrdHistoryMeta {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrdHistoryRecord extends PrdHistoryMeta {
  prdMarkdown: string;
  markers: AvailableMarker[];
}

export type RequirementPoolStatus = "pending" | "suspended";

export interface RequirementPoolMeta {
  id: string;
  title: string;
  status: RequirementPoolStatus;
  currentStep?: WorkflowStep;
  createdAt: string;
  updatedAt: string;
}

export interface RequirementPoolRecord extends RequirementPoolMeta {
  snapshot: WorkflowState | null;
  unlockedSteps: WorkflowStep[];
}

export type PrdReviewSeverity = "high" | "medium" | "low";

export interface PrdChainMetrics {
  grade: "S" | "M" | "L" | "XL";
  baseScore?: number;
  p0Count: number;
  p1Count: number;
  completenessRating?: "A" | "B" | "C" | "D";
  clarityDefects?: number;
  logicConclusion?: string;
  mappingRate?: string;
  mappingPass?: boolean;
  pitfallHits?: string[];
}

export interface PrdReviewIssue {
  id: string;
  severity: PrdReviewSeverity;
  section: string;
  anchorText: string;
  issue: string;
  suggestion: string;
  resolved?: boolean;
}

export interface PrdReviewRound {
  round: number;
  summary: string;
  passed: boolean;
  issues: PrdReviewIssue[];
  time: string;
  chainMetrics?: PrdChainMetrics;
}

export interface WorkflowState {
  title: string;
  historyId: string;
  poolId: string;
  currentStep: WorkflowStep;

  // Step 1: Requirement clarification
  requirement: string;
  clarification: {
    requirement: string;
    rounds: ClarificationAnswer[][];
    complete: boolean;
  } | null;
  // Optional code match & local knowledge base match
  enableCodeMatch: boolean;
  codeDir: string;
  codeMatchResult: { requirement: string; codeDir: string; matches: CodeMatchItem[] } | null;
  enableLocalKnowledge?: boolean;
  localKnowledgeMatchResult?: {
    requirement: string;
    dir: string;
    matches: CodeMatchItem[];
    title?: string;
  } | null;
  supplementedRequirement: string;

  // Step 2: Flowchart
  flowchartMermaid: string;
  flowchartImageDataUrl: string;
  flowchartHtmlUrl: string;
  flowchartRequirement: string;
  flowchartFeedback: string;
  flowchartHistory: { round: number; note: string; time: string }[];
  flowchartConfirmed: boolean;

  // Step 3: Screenshots & Interactive Prototype
  selectedScreenshots: (ScreenshotItem & { figure: number; size: number })[];
  prototypeHtml: string;
  prototypePreviewUrl: string;
  prototypeCaptures: PrototypeCaptureItem[];
  prototypeDescription: string;
  prototypeEditPrompt: string;
  prototypeConfirmed: boolean;

  // Step 4: PRD Generation
  prdMarkdown: string;
  prdReviewRounds?: PrdReviewRound[];
  prdGateRounds?: PrdReviewRound[];
  archivePrdOnComplete?: boolean;
}
