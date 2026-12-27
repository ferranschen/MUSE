export interface PipelineStep {
  agent: string
  purpose: string
  order: number
}

export type AgentStatus = 'idle' | 'running' | 'stopped' | 'waiting' | 'awaiting_approval' | 'executing'

export interface LogEntry {
  timestamp: string
  message: string
  type: 'info' | 'error' | 'success' | 'agent'
}

export type GranularityLevel = 1 | 2 | 3 | 4 | 5

export interface GranularityData {
  l1_outcome: {
    label: string;
    status: 'pending' | 'active' | 'success' | 'error' | 'warning';
    warnings?: string[];
    data_level_warnings?: string[];
    agent_level_warnings?: string[];
    revision_suggestions?: string[];
    suggestions?: string[];
  }
  l2_strategy: string
  l3_tactics: string[]
  l4_operation: {
    tactic_index?: number
    action: string
    files: string[]
  }[]
  l5_trace: {
    thoughts?: string
    code?: string
    code_files?: { name: string; content: string }[]
    logs?: string[]
    io?: { input?: unknown, output?: unknown }
    debug?: string
  }
  loading?: boolean  // true while L2-L5 LLM translation is pending
  richArtifacts?: {
    code?: string;
    chartType?: 'bar' | 'line' | 'scatter' | 'area';
    chartData?: unknown[];
    summary?: string;
    files?: string[];
    image?: string;
    imageTooltip?: string;
    images?: string[];  // multiple sandbox PNG URLs
  }
  pendingQuestion?: {
    question: string;
    options: string[];
  }
  decisions?: {
    question: string;
    answer: string;
  }[];
}

export interface EnrichedStep extends PipelineStep {
  id: string;
  granularityData: GranularityData;
}

export interface Reference {
  id: string
  label: string
  stepIndex: number
}

export interface QAPair {
  question: string
  answer: string
  references: Reference[]
  linkedStep?: EnrichedStep
}

export interface TreeSummaryNode {
  id: string
  label: string
  type_label?: string | null
  type?: 'default' | 'run' | 'tool' | 'llm'
  duration_s?: number
  tokens?: number
  details?: string
  children?: TreeSummaryNode[]
}

export interface TreeSummary {
  agent_name: string
  status: 'success' | 'error' | 'running'
  duration_s: number
  total_tokens: number
  nodes: TreeSummaryNode[]
}

// ── DiLLS three-layer types ──────────────────────────────────────────────────

/** Operation Level: a single raw tool call + result */
export interface DiLLSOperation {
  type: string         // "bash" | "file_write" | "file_read" | "search" | ...
  name: string         // "Bash" | "Write" | "Read" | "Glob" | "Grep"
  input_brief: string  // command, file path, or search pattern (truncated)
  output_brief: string // tool result (truncated, prefixed "[ERROR]" on failure)
}

/** Action Level: one meaningful thing the agent did */
export interface DiLLSAction {
  description: string    // "Loaded titanic.csv and profiled 891 rows × 12 columns"
  type: string           // "data_read"|"code_run"|"analysis"|"visualization"|"model_training"|"report"
  result_summary: string // "Found 177 missing Age values (19.9%)"
  files: string[]        // filenames produced or used
}

/** Activity Level: the step as a whole */
export interface DiLLSActivity {
  label: string           // step name, e.g. "Data Profiling"
  description: string     // 1-sentence goal of this step
  status: 'success' | 'warning' | 'error'
  warnings: string[]
  error_summary?: string
}

/** One complete [STEP_COMPLETE] segment with all three DiLLS layers */
export interface DiLLSStep {
  step_name: string
  agent_name?: string
  purpose?: string
  order: number
  activity: DiLLSActivity | null   // null while Gemini is running
  actions: DiLLSAction[]
  operations: DiLLSOperation[]
  loading: boolean
}

export interface V2AgentEvent {
  event: 'agent_start' | 'agent_message' | 'agent_handoff' | 'agent_complete' | 'agent_error'
  agent: string
  target?: string
  step?: string
  message: string
  status?: 'running' | 'success' | 'error'
  files?: string[]
  timestamp?: string
}

// ─────────────────────────────────────────────────────────────────────────────

export interface ChatMessage {
  id: string
  content: string
  role: 'user' | 'assistant'
  timestamp: Date
  relevantFiles?: string[]
  qaPairs?: QAPair[]
  linkedStep?: EnrichedStep
  referencedStep?: string  // Step name being referenced
  suggestedActions?: string[]  // Suggested next steps as clickable options
  selectedAction?: string     // The action user selected from suggestedActions
  clarificationQuestions?: {
    question: string
    options: string[]
    selectedOption?: string
  }  // AI asks clarification with options
  v2TreeData?: TreeSummary  // V2: LLM-summarized agent trace tree
  v2dSteps?: DiLLSStep[]   // V2 DiLLS: three-layer step cards
  v2AgentEvents?: V2AgentEvent[]
  verifySuggestions?: {
    filePath: string
    selection: string
    suggestions: string[]
    loading: boolean
  }
}
