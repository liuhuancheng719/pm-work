export type AgentCliId =
  | "codex"
  | "qoderclicn"
  | "qodercli"
  | "antigravity"
  | "codebuddy"
  | "gemini"
  | "grok"
  | "minimax"
  | "deepseek"
  | "glm"
  | "trae"
  | "hermes"
  | "claude"
  | "cursor"
  | "opencode"
  | "copilot"
  | "qwen"
  | "kimi";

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

export type AgentGuidePlatform = "mac" | "win";

export interface AgentPlatformGuide {
  shellLabel: string;
  installCommand: string;
  loginCommand: string;
  installNote?: string;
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
  installGuides: Record<AgentGuidePlatform, AgentPlatformGuide>;
  docsUrl: string;
  availableModels: AgentModelOption[];
  modelsHint?: string;
  supportedEfforts: AgentReasoningEffort[];
  supportsEffort: boolean;
  preference: AgentPreference;
}

export type McpTransportType = "http" | "stdio";

export interface McpServerConfig {
  id: string;
  name: string;
  rawConfig: string;
  transport: McpTransportType;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  toolNames?: string[];
  toolCount?: number;
  connectedAt?: string;
}

export interface PublicMcpServerConfig {
  id: string;
  name: string;
  transport: McpTransportType;
  endpointSummary: string;
  toolNames: string[];
  toolCount: number;
  connectedAt: string;
}

export interface DingtalkMcpConfig {
  rawConfig: string;
  transport: McpTransportType;
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  toolName?: string;
  toolNames?: string[];
  toolCount?: number;
  targetParentId?: string;
  connectedAt?: string;
}

export interface PublicDingtalkMcpConfig {
  configured: boolean;
  transport: McpTransportType;
  endpointSummary: string;
  toolName: string;
  toolNames: string[];
  toolCount: number;
  targetParentId: string;
  connectedAt: string;
}

export const DEFAULT_HELPDESK_STATUS_FILTER = "复审通过,待确认";
export const DEFAULT_HELPDESK_MCP_URL = "https://helpdesk.tcsl.com.cn/mcp";

export type KnowledgeBaseType = "local" | "git";
export const LEGACY_LOCAL_KNOWLEDGE_BASE_ID = "kb-local-legacy";

export interface KnowledgeBaseItem {
  id: string;
  name: string;
  type: KnowledgeBaseType;
  location: string;
  branch?: string;
  lastSyncedAt?: string;
  syncError?: string;
}

export interface WorkbenchConfig {
  helpdeskApiKey?: string;
  helpdeskPmName?: string;
  helpdeskPmId?: string;
  helpdeskStatusFilter?: string;
  helpdeskModuleFilter?: string;
  helpdeskMcpUrl?: string;
  recentCodeDirs: string[];
  mcpServers?: McpServerConfig[];
  dingtalkMcp?: DingtalkMcpConfig | null;
  intakeEnabled?: boolean;
  lastSeenAppVersion?: string;
  inboundMcpEnabled?: boolean;
  inboundMcpToken?: string;
  knowledgeSpaceId?: string;
  knowledgeApiKey?: string;
  knowledgeRepoCount?: number;
  knowledgeBases?: KnowledgeBaseItem[];
  localKnowledgeDir?: string;
  prdArchiveDir?: string;
  requirementStorageDir?: string;
  selectedAgentId?: AgentCliId | "";
  agentPreferences?: Partial<Record<AgentCliId, AgentPreference>>;
}

export interface PublicWorkbenchConfig {
  intakeEnabled: boolean;
  lastSeenAppVersion: string;
  helpdeskConfigured: boolean;
  helpdeskApiKeyMasked: string;
  helpdeskPmName: string;
  helpdeskPmId: string;
  helpdeskStatusFilter: string;
  helpdeskModuleFilter: string;
  helpdeskMcpUrl: string;
  mcpServers: PublicMcpServerConfig[];
  dingtalkMcp?: PublicDingtalkMcpConfig | null;
  knowledgeConnected: boolean;
  knowledgeSpaceId: string;
  knowledgeApiKeyMasked: string;
  knowledgeRepoCount: number;
  knowledgeBases: KnowledgeBaseItem[];
  localKnowledgeDir: string;
  prdArchiveDir: string;
  requirementStorageDir: string;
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

export type IntakeSourceType = "helpdesk" | "other";
export type IntakePoolStatus =
  | "clarifying"
  | "clarified"
  | "in_workbench"
  | "suspended"
  | "rejected"
  | "completed";

export interface IntakeTicket {
  id: string;
  source_type: IntakeSourceType;
  source_label: string;
  title: string;
  content: string;
  helpdesk_status: string;
  pool_status: IntakePoolStatus;
  product: string;
  module: string;
  submitter: string;
  dept: string;
  created_at: string;
  examiner: string | null;
  examiner_at: string | null;
  reviewer: string | null;
  reviewer_at: string | null;
  helpdesk_url: string;
  code_checked: boolean;
  code_findings: string[];
  clarification: { complete: boolean; rounds: ClarificationAnswer[][] };
  pm_note: string;
  workbench_title: string;
  prd_file: string;
  pm_work_id?: string;
  status_reason?: string;
}

export interface IntakePoolData {
  updated_at: string;
  tickets: IntakeTicket[];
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
  completedAt?: string;
  completed?: boolean;
  hasSnapshot?: boolean;
  intakeTicketId?: string;
}

export interface RequirementStorageSyncResult {
  suspended: number;
  completed: number;
  failures: { id?: string; title: string; error: string }[];
}

export interface PrdHistoryRecord extends PrdHistoryMeta {
  prdMarkdown: string;
  markers: AvailableMarker[];
  snapshot?: WorkflowState | null;
  unlockedSteps?: WorkflowStep[];
}

export type RequirementPoolStatus = "pending" | "suspended";
export type RequirementPoolSource = "manual" | "mcp";

export interface RequirementPoolMeta {
  id: string;
  title: string;
  status: RequirementPoolStatus;
  currentStep?: WorkflowStep;
  intakeTicketId?: string;
  contentPreview?: string;
  source?: RequirementPoolSource;
  createdAt: string;
  updatedAt: string;
}

export interface RequirementPoolRecord extends RequirementPoolMeta {
  content?: string;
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

export type PrdFixMode = "replace" | "append";

export interface PrdFixOption {
  id: string;
  label: string;
  rationale?: string;
  recommended?: boolean;
  mode: PrdFixMode;
  targetText?: string;
  replacement: string;
}

export interface PrdReviewIssue {
  id: string;
  severity: PrdReviewSeverity;
  section: string;
  anchorText: string;
  issue: string;
  suggestion: string;
  resolved?: boolean;
  fixOptions?: PrdFixOption[];
  appliedFixId?: string;
}

export interface PrdReviewRound {
  round: number;
  summary: string;
  passed: boolean;
  issues: PrdReviewIssue[];
  time: string;
  chainMetrics?: PrdChainMetrics;
}

export interface RequirementAttachment {
  id: string;
  name: string;
  size: number;
  ext: string;
  text: string;
}

export interface WorkflowState {
  title: string;
  historyId: string;
  poolId: string;
  intakeTicketId?: string;
  currentStep: WorkflowStep;

  // Step 1: Requirement clarification
  requirement: string;
  requirementFiles?: RequirementAttachment[];
  clarification: {
    requirement: string;
    rounds: ClarificationAnswer[][];
    complete: boolean;
  } | null;
  // Optional MCP & local knowledge base match
  enabledMcpIds?: string[];
  enableCodeMatch: boolean;
  codeDir: string;
  codeMatchResult: { requirement: string; codeDir: string; matches: CodeMatchItem[] } | null;
  enabledKnowledgeBaseIds?: string[];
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
  prototypeHistory?: { round: number; note: string; time: string }[];
  prototypeConfirmed: boolean;

  // Step 4: PRD Generation
  prdMarkdown: string;
  prdReviewRounds?: PrdReviewRound[];
  prdGateRounds?: PrdReviewRound[];
  archivePrdOnComplete?: boolean;
}
