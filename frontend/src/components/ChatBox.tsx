import { RefObject, useRef, useEffect, useState, useCallback } from 'react'
import { File as FileIcon, X, Layers, Plus, Send, FileCode, FileJson, Image, CornerDownRight, Pause, Play, ChevronDown, ChevronsRight, Loader2, AlertTriangle } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { ChatMessage, GranularityLevel, DiLLSStep, V2AgentEvent } from '../types'
import { StepAnalysisCard } from './StepAnalysisCard'
import AgentTraceTree from './AgentTraceTree'
import { trackUserAction } from '../utils/userActionTracker'
import { filterFrontendVisiblePaths } from '../utils/fileVisibility'

// ── DiLLS Three-Level Step Renderer ─────────────────────────────────────────

const V2_STATUS_STYLES = {
  success: { badge: 'bg-[#93be74] text-white', label: 'completed' },
  warning: { badge: 'bg-[#d4875f] text-white', label: 'failed' },
  error: { badge: 'bg-[#d4875f] text-white', label: 'failed' },
  pending: { badge: 'bg-[#999999] text-white', label: 'not started' },
} as const

function getV2Status(step: DiLLSStep) {
  if (step.loading) return 'pending' as const
  const status = step.activity?.status
  if (status === 'success') return 'success' as const
  if (status === 'warning') return 'warning' as const
  if (status === 'error') return 'error' as const
  return 'pending' as const
}



function summarizeStepResult(step?: DiLLSStep) {
  if (!step) return 'The dashboard is waiting for a more concrete activity summary.'
  if (step.activity?.warnings?.length) return step.activity.warnings[0]
  if (step.actions[0]?.result_summary) return step.actions[0].result_summary
  const failedOperation = step.operations.find((op) => op.output_brief?.startsWith('[ERROR]'))
  if (failedOperation?.output_brief) return failedOperation.output_brief.replace(/^\[ERROR\]\s*/, '')
  return step.activity?.description || 'The dashboard is waiting for a more concrete activity summary.'
}

function buildOperationNarrative(step: DiLLSStep) {
  const primaryAgent = step.agent_name || step.activity?.label || step.step_name || 'unknown-agent'
  return step.operations.map((op, idx) => ({
    id: idx + 1,
    agent: primaryAgent,
    title: op.name || op.type,
    body: [op.input_brief, op.output_brief].filter(Boolean).join('\n\n') || 'No detailed tool output recorded.',
    failed: op.output_brief?.startsWith('[ERROR]') || false,
  }))
}

function agentTone(agent: string) {
  const palette = [
    { text: 'text-[#d3a160]', dot: 'bg-[#d3a160]' },
    { text: 'text-[#6a70ef]', dot: 'bg-[#6a70ef]' },
    { text: 'text-[#2e7dc2]', dot: 'bg-[#2e7dc2]' },
    { text: 'text-[#6b7280]', dot: 'bg-[#6b7280]' },
  ]
  const hash = agent.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
  return palette[hash % palette.length]
}

function DiLLSActionOperationView({ step, agentEvents = [] }: { step: DiLLSStep, agentEvents?: V2AgentEvent[] }) {
  const primaryAgent = step.agent_name || step.activity?.label || step.step_name || 'unknown-agent'
  const actions = step.actions.length > 0 ? step.actions : [{
    description: step.activity?.description || step.purpose || step.step_name,
    type: primaryAgent,
    result_summary: summarizeStepResult(step),
    files: [],
  }]
  const operations = buildOperationNarrative(step)
  const failed = getV2Status(step) !== 'success'

  return (
    <div className="min-h-[720px] bg-white">
      <div className="grid grid-cols-[minmax(0,0.95fr)_minmax(320px,1.05fr)]">
        <div className="border-r-4 border-dashed border-[#6a6b7d]">
          <div className="border-b border-[#d6d7e1] px-6 pt-5 pb-4">
            <div className="text-[18px] font-semibold text-[#2d3045]">Action</div>
          </div>
          <div className="px-6 py-6">
            <div className="min-w-0 space-y-8">
              {actions.map((action, idx) => {
                const tone = agentTone(primaryAgent)
                const actionLabel = action.type
                  ? action.type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
                  : primaryAgent
                return (
                  <div key={`${action.description}-${idx}`} className="min-w-0">
                    <div className={`mb-2 flex justify-start ${failed ? 'text-[#f07f59]' : 'text-[#93be74]'}`}>
                      <div className={`flex h-8 w-8 items-center justify-center rounded-full border-2 ${failed ? 'border-[#f7c5b4] bg-[#e07e5c]' : 'border-[#d8e9ca] bg-[#93be74]'} text-white`}>
                        {failed ? <X size={14} strokeWidth={3} /> : <ChevronsRight size={14} strokeWidth={3} />}
                      </div>
                    </div>
                    <div className={`mb-3 flex items-center gap-2 text-[17px] font-semibold ${tone.text}`}>
                      <span className={`h-3 w-3 rounded-full ${tone.dot}`} />
                      {idx + 1} {actionLabel}
                    </div>
                    <div className="bg-[#f6f0ea] px-4 py-4 text-[13px] leading-8 text-[#7a7a83]">
                      <div className="mb-2 border-b border-[#8c8d9a] pb-1 text-[14px] font-semibold leading-7 text-[#4f76b5]">
                        {action.description}
                      </div>
                      <div>{action.result_summary || summarizeStepResult(step)}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        <div className="bg-[#fbfbfc]">
          <div className="border-b border-[#d6d7e1] px-6 pt-5 pb-4">
            <div className="text-[18px] font-semibold text-[#2d3045]">Operations</div>
          </div>
          <div className="px-6 py-6 space-y-8">
            {agentEvents.length > 0 ? agentEvents.map((event, idx) => {
              const tone = agentTone(event.agent)
              const title =
                event.event === 'agent_handoff'
                  ? `${event.agent} -> ${event.target || 'next agent'}`
                  : `${event.agent}`
              
              const preprocessedText = (event.message || '(no message)')
                .replace(/\n(?:\s*\n){2,}/g, '\n\n')
                .replace(/([^\n])\n([^\n])/g, '$1  \n$2')

              return (
                <div key={`${event.timestamp || idx}-${event.event}-${event.agent}`} className="flex gap-3 items-start flex-row">
                  <div className={`mt-1 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-full shadow-sm text-white ${tone.dot}`}>
                    <span className="text-[10px] font-bold leading-none tracking-wider">
                      {event.agent.slice(0, 3).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col w-full">
                    <div className="mb-1 ml-1 flex items-center gap-2 text-[12px] font-bold text-gray-500">
                      <span className={tone.text}>{title}</span>
                      <span className="font-normal text-gray-400 px-0.5">•</span>
                      <span className="font-normal text-gray-400">
                        {event.step || event.event}
                      </span>
                    </div>
                    <div className="rounded-lg px-4 py-3 shadow-sm bg-white border border-gray-200">
                      <div className="prose prose-sm max-w-none prose-indigo prose-pre:bg-gray-50 prose-pre:text-gray-800 prose-pre:border prose-pre:border-gray-200">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          rehypePlugins={[rehypeRaw]}
                          components={{
                            // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
                            code: ({ node: _node, inline, className, children, ...props }: any) => {
                              const match = /language-(\w+)/.exec(className || '')
                              return !inline && match ? (
                                <SyntaxHighlighter
                                  {...props}
                                  children={String(children).replace(/\n$/, '')}
                                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                  style={oneLight as any}
                                  language={match[1]}
                                  PreTag="div"
                                />
                              ) : (
                                <code {...props} className={className}>
                                  {children}
                                </code>
                              )
                            }
                          }}
                        >
                          {preprocessedText}
                        </ReactMarkdown>
                      </div>
                    </div>
                  </div>
                </div>
              )
            }) : operations.length > 0 ? operations.map((operation) => {
              const tone = agentTone(operation.agent)
              const preprocessedText = (operation.body || '(no output)')
                .replace(/\n(?:\s*\n){2,}/g, '\n\n')
                .replace(/([^\n])\n([^\n])/g, '$1  \n$2')

              return (
                <div key={operation.id} className="flex gap-3 items-start flex-row">
                  <div className={`mt-1 flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-full shadow-sm text-white ${tone.dot}`}>
                    <span className="text-[10px] font-bold leading-none tracking-wider">
                      {operation.agent.slice(0, 3).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col w-full">
                    <div className="mb-1 ml-1 flex items-center gap-2 text-[12px] font-bold text-gray-500">
                      <span className={tone.text}>{operation.agent}</span>
                      <span className="font-normal text-gray-400 px-0.5">•</span>
                      <span className="font-normal text-gray-400">
                        {operation.title}
                      </span>
                    </div>
                    <div className="rounded-lg px-4 py-3 shadow-sm bg-white border border-gray-200">
                      <div className={`prose prose-sm max-w-none prose-indigo prose-pre:bg-gray-50 ${operation.failed ? 'prose-pre:text-red-700 text-red-700' : 'prose-pre:text-gray-800'} prose-pre:border prose-pre:border-gray-200`}>
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          rehypePlugins={[rehypeRaw]}
                          components={{
                            // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
                            code: ({ node: _node, inline, className, children, ...props }: any) => {
                              const match = /language-(\w+)/.exec(className || '')
                              return !inline && match ? (
                                <SyntaxHighlighter
                                  {...props}
                                  children={String(children).replace(/\n$/, '')}
                                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                  style={oneLight as any}
                                  language={match[1]}
                                  PreTag="div"
                                />
                              ) : (
                                <code {...props} className={className}>
                                  {children}
                                </code>
                              )
                            }
                          }}
                        >
                          {preprocessedText}
                        </ReactMarkdown>
                      </div>
                    </div>
                  </div>
                </div>
              )
            }) : (
              <div className="text-[14px] text-gray-500 italic">
                No operation trace recorded yet.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Agent Thinking Bubble ───────────────────────────────────────────────────
const BRAILLE = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

const THINK_STAGES = [
  { label: 'Reviewing context', ms: 1600 },
  { label: 'Working through the request', ms: 2400 },
  { label: 'Preparing the next update', ms: Infinity },
]

function parseReferencedSelectionMessage(content: string) {
  const patterns: Array<{ re: RegExp; promptGroup: number; fileGroup: number; selGroup: number }> = [
    { re: /^What is this selection in (.+?)\?\n\n([\s\S]+)$/s, promptGroup: 0, fileGroup: 1, selGroup: 2 },
    { re: /^Help me verify whether this selection in (.+?) looks correct\.\n\n([\s\S]+)$/s, promptGroup: 0, fileGroup: 1, selGroup: 2 },
    { re: /^(Help me verify [^\n]+)\n\n\[(.+?)\]\n([\s\S]+)$/s, promptGroup: 1, fileGroup: 2, selGroup: 3 },
    { re: /^([^\n]+)\n\n\[(.+?)\]\n([\s\S]+)$/s, promptGroup: 1, fileGroup: 2, selGroup: 3 },
  ]

  for (const { re, promptGroup, fileGroup, selGroup } of patterns) {
    const match = content.match(re)
    if (match) {
      return {
        prompt: promptGroup === 0 ? match[0].slice(0, match[0].indexOf('\n\n')) : match[promptGroup],
        filePath: match[fileGroup],
        selection: match[selGroup].trim(),
      }
    }
  }

  return null
}

interface StructuredUserSection {
  label: string
  content: string
  mono?: boolean
}

function parseStructuredUserMessage(content: string): { prompt: string; sections: StructuredUserSection[] } | null {
  const referencedSelection = parseReferencedSelectionMessage(content)
  if (referencedSelection) {
    return {
      prompt: referencedSelection.prompt,
      sections: [
        { label: 'Referenced Selection', content: referencedSelection.filePath },
        { label: 'Selection Content', content: referencedSelection.selection, mono: true },
      ],
    }
  }

  const reviseMatch = content.match(/^Revise step "(.+?)"\n\nWarnings:\n([\s\S]+?)\n\nRevision plan:\n([\s\S]+)$/s)
  if (reviseMatch) {
    return {
      prompt: `Revise "${reviseMatch[1]}"`,
      sections: [
        { label: 'Warnings', content: reviseMatch[2].trim() },
        { label: 'Revision Plan', content: reviseMatch[3].trim() },
      ],
    }
  }

  const askMatch = content.match(/^Explain why there are warnings in "(.+?)":\s*([\s\S]+)$/s)
  if (askMatch) {
    return {
      prompt: `Ask about warnings in "${askMatch[1]}"`,
      sections: [
        { label: 'Warnings', content: askMatch[2].trim() },
      ],
    }
  }

  return null
}

export function StructuredUserMessage({ prompt, sections }: { prompt: string; sections: StructuredUserSection[] }) {
  return (
    <div className="space-y-3">
      <div className="text-[15px] leading-7 text-gray-900">
        {prompt}
      </div>
      {sections.map((section) => (
        <div key={`${section.label}-${section.content.slice(0, 24)}`} className="rounded-xl border border-gray-200 bg-gray-100/90 px-4 py-3">
          <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">
            {section.label}
          </div>
          {section.mono ? (
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-white px-3 py-3 font-mono text-[13px] leading-6 text-gray-700">
              {section.content}
            </pre>
          ) : (
            <div className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 bg-white px-3 py-3 text-[13px] leading-6 text-gray-700">
              {section.content}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function AgentThinkingBubble({ currentActivity }: { currentActivity?: string }) {
  const [frame, setFrame] = useState(0)
  const [stageIdx, setStageIdx] = useState(0)
  const activityText = (currentActivity || '').trim() || 'Working on your request...'

  useEffect(() => {
    const t = setInterval(() => setFrame(f => (f + 1) % BRAILLE.length), 80)
    return () => clearInterval(t)
  }, [])

  const advance = useCallback(() => {
    setStageIdx(i => Math.min(i + 1, THINK_STAGES.length - 1))
  }, [])

  useEffect(() => {
    const ms = THINK_STAGES[stageIdx].ms
    if (ms === Infinity) return
    const t = setTimeout(advance, ms)
    return () => clearTimeout(t)
  }, [stageIdx, advance])

  const stage = THINK_STAGES[stageIdx]

  return (
    <div className="rounded-lg px-4 py-3 shadow-sm bg-white border border-gray-200">
      <div className="text-sm text-gray-800 mb-2">{activityText}</div>
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span className="font-mono text-indigo-400 w-3 shrink-0">{BRAILLE[frame]}</span>
        <span>{stage.label}...</span>
        {stageIdx > 0 && THINK_STAGES.slice(0, stageIdx).map(s => (
          <span key={s.label} className="text-gray-300">· {s.label} ✓</span>
        ))}
      </div>
    </div>
  )
}
// ── v2.1 Chatroom-Style Step Card ────────────────────────────────────────────

function DiLLSChatStepCard({ step, index }: { step: DiLLSStep; index: number }) {
  const [isExpanded, setIsExpanded] = useState(false)
  const statusKey = getV2Status(step)
  const styles = V2_STATUS_STYLES[statusKey]
  const stepTitle = step.activity?.label?.trim() || step.actions[0]?.description?.trim() || step.agent_name || 'Agent update'
  const stepSummary = step.activity?.description?.trim() || step.actions[0]?.result_summary?.trim() || ''
  const errorSummary = step.activity?.error_summary?.trim() || ''

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden bg-white mb-2">
      <button
        className="w-full flex items-start gap-3 px-4 py-3 text-left"
        onClick={() => setIsExpanded(prev => !prev)}
      >
        <span className="text-xs font-mono text-gray-400 w-5 flex-shrink-0 text-center">
          {index + 1}
        </span>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full flex-shrink-0 ${styles.badge}`}>
          {step.loading ? 'running' : styles.label}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-gray-900 truncate">{stepTitle}</div>
          {stepSummary && (
            <div className="mt-1 text-sm leading-6 text-gray-500">{stepSummary}</div>
          )}
        </div>
        <div className="flex items-center gap-3 flex-shrink-0 pt-0.5">
          {errorSummary && (
            <div className="relative group">
              <div className="inline-flex items-center justify-center text-red-500">
                <AlertTriangle size={14} />
              </div>
              <div className="pointer-events-none absolute right-0 top-full z-20 mt-2 hidden w-64 rounded border border-red-200 bg-white px-3 py-2 text-left text-xs leading-5 text-gray-700 shadow-sm group-hover:block">
                {errorSummary}
              </div>
            </div>
          )}
          {step.agent_name && (
            <span className="text-xs text-gray-400">
              {step.agent_name}
            </span>
          )}
        {step.loading ? (
          <span className="text-xs text-gray-300 flex-shrink-0">...</span>
        ) : (
          <ChevronDown
            size={14}
            className={`flex-shrink-0 text-gray-400 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
          />
        )}
        </div>
      </button>

      {isExpanded && !step.loading && (
        <div className="border-t border-gray-100">
          <DiLLSActionOperationView step={step} />
        </div>
      )}

      {step.loading && (
        <div className="border-t border-gray-100 px-4 py-3 text-sm text-gray-400">
          running
        </div>
      )}
    </div>
  )
}

function DiLLSChatLoadingCard({ label = 'Pipeline starting…' }: { label?: string }) {
  return (
    <div className="border border-gray-200 rounded-lg bg-white mb-2">
      <div className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <span className="text-xs font-mono text-gray-400 w-5 flex-shrink-0 text-center">1</span>
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full flex-shrink-0 bg-gray-100 text-gray-500">
          running
        </span>
        <span className="text-sm text-gray-500 flex-1 truncate">{label}</span>
        <span className="text-xs text-gray-300 flex-shrink-0">...</span>
      </div>
    </div>
  )
}

// ── Verify Suggestions Card ──────────────────────────────────────────────────

interface VerifySuggestionsCardProps {
  filePath: string
  selection: string
  suggestions: string[]
  loading: boolean
  onSelect: (suggestion: string, filePath: string, selection: string) => void
  onTypeOwn: (filePath: string, selection: string) => void
}

export function VerifySuggestionsCard({ filePath, selection, suggestions, loading, onSelect, onTypeOwn }: VerifySuggestionsCardProps) {
  const fileName = filePath.split('/').pop() || filePath
  const selectionPreview = selection.length > 400 ? selection.slice(0, 400) + '…' : selection

  return (
    <div className="space-y-3">
      <div className="text-sm text-gray-700">
        <span className="font-medium text-gray-900">Verify:</span>{' '}
        <span className="font-mono text-indigo-700 text-xs bg-indigo-50 px-1.5 py-0.5 rounded">{fileName}</span>
      </div>
      {selectionPreview && (
        <div className="text-xs text-gray-500 font-mono bg-gray-50 border border-gray-200 rounded px-3 py-2 max-h-24 overflow-y-auto whitespace-pre-wrap">
          {selectionPreview}
        </div>
      )}
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-2">
          <Loader2 size={14} className="animate-spin text-indigo-500" />
          <span>Generating a few things to verify...</span>
        </div>
      ) : suggestions.length > 0 ? (
        <div className="space-y-2">
          <div className="text-xs text-gray-500 font-medium uppercase tracking-wide">A Few Things to Verify</div>
          {suggestions.map((s, i) => (
            <button
              key={i}
              onClick={() => onSelect(s, filePath, selection)}
              className="w-full text-left text-sm px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 transition-colors"
            >
              {s}
            </button>
          ))}
          <button
            onClick={() => onTypeOwn(filePath, selection)}
            className="w-full text-left text-sm px-3 py-2 rounded-lg border border-dashed border-gray-300 text-gray-500 hover:text-gray-700 hover:border-gray-400 transition-colors"
          >
            Others
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-sm text-gray-500">Could not generate suggestions. Type your own thing to verify below.</div>
          <button
            onClick={() => onTypeOwn(filePath, selection)}
            className="w-full text-left text-sm px-3 py-2 rounded-lg border border-dashed border-gray-300 text-gray-500 hover:text-gray-700 hover:border-gray-400 transition-colors"
          >
            Others
          </button>
        </div>
      )}
    </div>
  )
}

// ────────────────────────────────────────────────────────────────────────────

interface ChatBoxProps {
  messages: ChatMessage[]
  inputMessage: string
  setInputMessage: (msg: string) => void
  sendMessage: (msg?: string) => void
  isConnected: boolean
  isWaiting: boolean
  agentActivity?: string
  chatEndRef: RefObject<HTMLDivElement>
  uploadedFiles?: File[]
  onRemoveFile?: (index: number) => void
  showPlan?: boolean
  showCoT?: boolean
  showCode?: boolean
  showLogs?: boolean
  onBadgeClick?: (stepName: string) => void
  onReferenceClick?: (stepIndex: number) => void
  onPlusClick?: () => void
  onAskAboutWarning?: (stepId: string, warnings: string[]) => void
  onRevise?: (stepId: string, stepOrder: number) => void
  onFileClick?: (filePath: string) => void
  globalLevel?: GranularityLevel
  onQuestionAnswer?: (stepId: string, answer: string) => void
  isPaused?: boolean
  onPauseToggle?: () => void
  viewVersion?: 'v1' | 'v2.1' | 'v3'
  hasUserId?: boolean
  onVerifySuggestionSelect?: (suggestion: string, filePath: string, selection: string) => void
  onVerifySuggestionTypeOwn?: (filePath: string, selection: string) => void
}

export default function ChatBox({
  messages,
  inputMessage,
  setInputMessage,
  sendMessage,
  isWaiting,
  agentActivity = '',
  chatEndRef,
  uploadedFiles = [],
  onRemoveFile,
  showPlan = true,
  showCoT = true,
  showCode = true,
  showLogs = true,
  onBadgeClick,
  onPlusClick,
  onAskAboutWarning,
  onRevise,
  onFileClick,
  globalLevel = 3,
  onQuestionAnswer,
  isPaused = false,
  onPauseToggle,
  viewVersion = 'v3',
  hasUserId = false,
  onVerifySuggestionSelect,
  onVerifySuggestionTypeOwn,
}: ChatBoxProps) {

  const [inlineLevels, setInlineLevels] = useState<Record<string, GranularityLevel>>({})
  const scrollTrackerRef = useRef({ lastScrollTop: 0, lastLogTime: 0 })
  const canSubmit = hasUserId
  const isRunLocked = isWaiting && (viewVersion === 'v1' || viewVersion === 'v2.1')
  const hasActiveV21Message = viewVersion === 'v2.1' && messages.some((msg) => (
    msg.role === 'assistant' &&
    (
      (msg.v2dSteps && msg.v2dSteps.length > 0) ||
      (msg.v2AgentEvents && msg.v2AgentEvents.length > 0)
    )
  ))

  // Reset inline levels when global level changes to enforce synchronization
  useEffect(() => {
    setInlineLevels({});
  }, [globalLevel]);

  const getStepId = (name: string) => `step-${name.replace(/\s+/g, '-')}`

  const handleInternalBadgeClick = (stepName: string) => {
    const id = getStepId(stepName)
    const el = document.getElementById(id)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      // Add temporary highlight
      el.classList.remove('ring-0')
      el.classList.add('ring-2', 'ring-indigo-500', 'ring-offset-2', 'rounded-lg')
      setTimeout(() => {
        el.classList.remove('ring-2', 'ring-indigo-500', 'ring-offset-2')
        el.classList.add('ring-0')
      }, 2000)
    }
    onBadgeClick?.(stepName)
  }



  const inputRef = useRef<HTMLDivElement>(null)

  // Sync Input Content to State (Reverse Parse HTML -> serialized string)
  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    const html = e.currentTarget.innerHTML

    // We need to convert the Badge HTML back to the @[Step: ...] format for the backend
    const temp = document.createElement('div')
    temp.innerHTML = html
    const badges = temp.querySelectorAll('span[data-step-name]')
    badges.forEach(b => {
      b.replaceWith(`@[Step: ${(b as HTMLElement).innerText.trim()}]`)
    })

    // Also handle non-breaking spaces
    let text = temp.innerText || temp.textContent || ""
    text = text.replace(/\u00A0/g, ' '); // Replace &nbsp; with space

    setInputMessage(text)
  }

  const [attachedContexts, setAttachedContexts] = useState<{ type: string, content: string }[]>([])
  const [focusedContextIndex, setFocusedContextIndex] = useState<number | null>(null)

  const attachContext = useCallback((type: string, content: string) => {
    if (!type || !content) return
    setAttachedContexts(prev => {
      const newContexts = [...prev, { type, content }]
      setFocusedContextIndex(newContexts.length - 1)
      return newContexts
    })
  }, [])

  useEffect(() => {
    const onAddContext = (evt: Event) => {
      const customEvt = evt as CustomEvent<{ type?: string, content?: string }>
      const type = customEvt.detail?.type
      const content = customEvt.detail?.content
      if (!type || !content) return
      trackUserAction('drop_context', { transport: 'menu', type, preview: String(content).slice(0, 120) })
      attachContext(type, content)
    }
    window.addEventListener('app:add-context', onAddContext as EventListener)
    return () => window.removeEventListener('app:add-context', onAddContext as EventListener)
  }, [attachContext])

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()

    // Try to parse JSON context
    try {
      const jsonData = e.dataTransfer.getData('application/json');
      if (jsonData) {
        const data = JSON.parse(jsonData);
        if (data.activeContext) { // For recursive drag, ignore
          return;
        }
        if (data.type && data.content) {
          trackUserAction('drop_context', { transport: 'json', type: data.type, preview: String(data.content).slice(0, 120) })
          attachContext(data.type, data.content)
          return;
        }
      }
    } catch (err) {
      // Ignore parse error, fall back to text
    }

    // Fallback: Text insertion
    inputRef.current?.focus()
    const text = e.dataTransfer.getData('text/plain')
    if (text) {
      const match = text.match(/@\[Step:\s*(.*?)\]/)
      if (match) {
        trackUserAction('drop_context', { transport: 'text', type: 'STEP', step: match[1].trim() })
        const badgeHtml = `<span data-step-name="${match[1].trim()}" class="inline-flex items-center gap-1 mx-1 bg-gray-100 text-gray-900 border border-gray-200 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-tighter select-none" contenteditable="false"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-layers"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>${match[1]}</span>&nbsp;`
        document.execCommand('insertHTML', false, badgeHtml)
        if (inputRef.current) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          handleInput({ target: inputRef.current } as any)
        }
      } else {
        // Treat as a "Quote" context chip
        trackUserAction('drop_context', { transport: 'text', type: 'QUOTE', preview: text.slice(0, 120) })
        attachContext('QUOTE', text)
      }
    }
  }

  const handleInputClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    const badge = target.closest('[data-step-name]') as HTMLElement
    if (badge && badge.dataset.stepName) {
      e.preventDefault()
      e.stopPropagation()
      handleInternalBadgeClick(badge.dataset.stepName)
    }
  }

  // Sync serialized inputMessage back to contentEditable for external updates (like "Ask Step")
  useEffect(() => {
    if (!inputRef.current) return

    // Heuristic: If they are different, it was likely set externally
    const serializedCurrent = (() => {
      const temp = document.createElement('div')
      temp.innerHTML = inputRef.current.innerHTML
      temp.querySelectorAll('span[data-step-name]').forEach(b => {
        b.replaceWith(`@[Step: ${(b as HTMLElement).innerText.trim()}]`)
      })
      return (temp.innerText || temp.textContent || "").replace(/\u00A0/g, ' ')
    })()

    if (inputMessage !== serializedCurrent) {
      if (inputMessage === '') {
        inputRef.current.innerHTML = ''
      } else {
        const parts = inputMessage.split(/(@\[Step:.*?\])/g)
        let htmlNodeString = ''
        parts.forEach(part => {
          const match = part.match(/@\[Step:\s*(.*?)\]/)
          if (match) {
            htmlNodeString += `<span data-step-name="${match[1].trim()}" class="inline-flex items-center gap-1 mx-1 bg-gray-100 text-gray-900 border border-gray-200 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-tighter select-none" contenteditable="false"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-layers"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline></svg>${match[1]}</span>&nbsp;`
          } else {
            htmlNodeString += part
          }
        })
        inputRef.current.innerHTML = htmlNodeString

        // Place cursor at the end
        inputRef.current.focus()
        const range = document.createRange()
        const sel = window.getSelection()
        range.selectNodeContents(inputRef.current)
        range.collapse(false)
        sel?.removeAllRanges()
        sel?.addRange(range)
      }
    }
  }, [inputMessage])

  // Scroll Tracking implementation
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget
    if (!target) return

    const currentScrollTop = target.scrollTop
    const now = Date.now()
    const tracker = scrollTrackerRef.current

    // Throttle: Max 1 log per 1000ms
    if (now - tracker.lastLogTime > 1000) {
      const diff = currentScrollTop - tracker.lastScrollTop

      // Determine direction, require at least 20px movement
      if (Math.abs(diff) > 20) {
        const direction = diff > 0 ? 'down' : 'up'
        trackUserAction('scroll', { source: 'chat_area', direction, delta: Math.round(diff) })
        tracker.lastLogTime = now
      }
    }
    // Always update lastScrollTop to measure relative to current position next time
    tracker.lastScrollTop = currentScrollTop
  }

  return (
    <div
      className="flex-1 flex flex-col bg-white overflow-hidden relative"
      onDragOver={handleDragOver}
      onDrop={isRunLocked ? undefined : handleDrop}
      onCopy={() => {
        const selected = window.getSelection()?.toString() || ''
        trackUserAction('copy', { source: 'chat_area', length: selected.length, hasSelection: !!selected })
      }}
      onPaste={(e) => {
        const text = e.clipboardData?.getData('text/plain') || ''
        trackUserAction('paste', { source: 'chat_area', length: text.length, preview: text.slice(0, 120) })
      }}
    >
      {/* Global Granularity Slider - Inside Chatroom */}


      {/* Landing Hero Section */}
      {messages.length === 0 && (
        <div className="flex-1 flex flex-col items-center justify-center -mt-20 px-4 text-center">
          <h1 className="text-4xl font-semibold text-gray-800 mb-8 tracking-tight">
            What can I help with?
          </h1>
        </div>
      )}

      {/* Chat Messages */}
      {messages.length > 0 && (
        <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-white" onScroll={handleScroll}>
          {messages.map((msg) => {
            const hasV2Steps = !!(msg.v2dSteps && msg.v2dSteps.length > 0)
            const hasV2AgentEvents = !!(msg.v2AgentEvents && msg.v2AgentEvents.length > 0)
            // Skip assistant placeholder bubbles that have no content yet
            // (used as silent accumulators while v3 step cards are being streamed in)
            const isEmptyAssistant =
              msg.role === 'assistant' &&
              !msg.v2TreeData &&
              !msg.verifySuggestions &&
              (!msg.qaPairs || msg.qaPairs.length === 0) &&
              (!msg.v2dSteps || msg.v2dSteps.length === 0) &&
              (!msg.v2AgentEvents || msg.v2AgentEvents.length === 0) &&
              !msg.content
            if (isEmptyAssistant) return null

            // v2.1: render DiLLS steps as inline chatroom cards
            if (viewVersion === 'v2.1' && msg.role === 'assistant' && (hasV2Steps || hasV2AgentEvents)) {
              return (
                <div key={msg.id} className="flex gap-3 flex-row items-start">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-indigo-600 text-white flex-shrink-0">
                    <span className="text-xs font-bold">AI</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    {msg.content && (
                      <div className="rounded-lg px-4 py-3 shadow-sm bg-white text-gray-900 border border-gray-200 mb-3 text-sm">
                        {msg.content}
                      </div>
                    )}
                    {(msg.v2dSteps || []).map((step, idx) => (
                      <DiLLSChatStepCard key={step.step_name || idx} step={step} index={idx} />
                    ))}
                    {(msg.v2dSteps || []).length === 0 && hasV2AgentEvents && (
                      <DiLLSChatLoadingCard label={msg.content || 'Pipeline starting…'} />
                    )}
                  </div>
                </div>
              )
            }

            return (
              <div
                key={msg.id}
                className={`flex gap-3 items-start ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {/* Avatar */}
                <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${msg.role === 'user'
                  ? 'bg-gray-900 text-white'
                  : 'bg-green-600 text-white'
                  }`}>
                  <span className="text-xs font-bold">
                    {msg.role === 'user' ? 'YOU' : 'LLM'}
                  </span>
                </div>

                {/* Message Bubble */}
                <div className={`flex flex-col ${msg.role === 'user' ? 'max-w-[85%]' : 'w-full'}`}>
                  <div
                    className="rounded-lg px-4 py-3 shadow-sm bg-white text-gray-900 border border-gray-200"
                  >
                    {msg.verifySuggestions ? (
                      <VerifySuggestionsCard
                        filePath={msg.verifySuggestions.filePath}
                        selection={msg.verifySuggestions.selection}
                        suggestions={msg.verifySuggestions.suggestions}
                        loading={msg.verifySuggestions.loading}
                        onSelect={onVerifySuggestionSelect ?? (() => {})}
                        onTypeOwn={(filePath, selection) => {
                          onVerifySuggestionTypeOwn?.(filePath, selection)
                          inputRef.current?.focus()
                        }}
                      />
                    ) : msg.v2TreeData ? (
                      <AgentTraceTree data={msg.v2TreeData} />
                    ) : msg.qaPairs && msg.qaPairs.length > 0 ? (
                      <div className="space-y-6 py-1">
                        {/* Global Slider for execution-analysis message */}
                        {/* Global Slider removed - moved to App.tsx */}
                        {msg.qaPairs.map((qa, idx) => (
                          <div key={idx} className="group">
                            {/* If there's a linkedStep, only show the Step Card without question/answer wrapper */}
                            {qa.linkedStep ? (
                              <div id={getStepId(qa.linkedStep.purpose)} className="transition-all duration-300 ring-0">
                                <StepAnalysisCard
                                  step={qa.linkedStep}
                                  level={inlineLevels[`${msg.id}-${idx}`] || globalLevel}
                                  onLevelChange={(level) => {
                                    setInlineLevels(prev => ({
                                      ...prev,
                                      [`${msg.id}-${idx}`]: level
                                    }))
                                  }}
                                  onAskAboutWarning={onAskAboutWarning}
                                  onRevise={onRevise}
                                  onFileClick={onFileClick}
                                  showPlan={showPlan}
                                  showCoT={showCoT}
                                  showCode={showCode}
                                  showLogs={showLogs}
                                  isPaused={isPaused}
                                  onPauseToggle={onPauseToggle}
                                  stepNumber={idx + 1}
                                  onQuestionAnswer={onQuestionAnswer}
                                  viewVersion={viewVersion}
                                />
                              </div>
                            ) : (
                              <>
                                <div className="flex items-start gap-3 mb-2">
                                  <div className="mt-1.5 w-1.5 h-1.5 rounded-full bg-indigo-400 group-hover:scale-125 transition-transform" />
                                  <h3 className="text-sm font-bold text-gray-800 leading-snug group-hover:text-indigo-900 transition-colors">
                                    {qa.question}
                                  </h3>
                                </div>
                                <div className="pl-4 border-l-2 border-indigo-50 ml-0.5 space-y-4">
                                  <p className="text-sm text-gray-600 leading-relaxed font-normal">
                                    {qa.answer}
                                  </p>
                                </div>
                              </>
                            )}
                          </div>
                        ))}

                        {/* Aggregated Decisions Summary REMOVED */}
                      </div>
                    ) : (
                      <div className="break-words">
                        {(() => {
                          const structuredUserMessage = msg.role === 'user'
                            ? parseStructuredUserMessage(msg.content)
                            : null

                          if (structuredUserMessage) {
                            return (
                              <StructuredUserMessage
                                prompt={structuredUserMessage.prompt}
                                sections={structuredUserMessage.sections}
                              />
                            )
                          }

                          const parts = msg.content.split('\n\n');
                          const contextParts = parts.filter(p => p.trim().startsWith('[CONTEXT:'));
                          const textParts = parts.filter(p => !p.trim().startsWith('[CONTEXT:'));

                          return (
                            <>
                              {contextParts.length > 0 && (
                                <div className="flex flex-wrap gap-2 mb-3">
                                  {contextParts.map((ctxStr, i) => {
                                    const match = ctxStr.match(/\[CONTEXT:\s*(.*?)\]\n(.*)/s);
                                    if (!match) return null;
                                    const type = match[1];
                                    const content = match[2];
                                    return (
                                      <div key={i} className="flex flex-col gap-0.5 px-3 py-2 bg-indigo-50/50 rounded-lg border border-indigo-100 text-xs text-indigo-800 shadow-sm max-w-full">
                                        <div className="flex items-center gap-2 mb-1">
                                          <span className="uppercase tracking-wider text-indigo-400 text-[9px] font-bold bg-white px-1.5 py-0.5 rounded border border-indigo-100">{type}</span>
                                        </div>
                                        <div className="opacity-90 font-mono text-[10px] bg-white/50 p-1 rounded border border-indigo-50 truncate max-w-[250px]">
                                          {content}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                              {textParts.length > 0 && (() => {
                                const preprocessedText = textParts.join('\n\n')
                                  .replace(/\n(?:\s*\n){2,}/g, '\n\n')
                                  .replace(/([^\n])\n([^\n])/g, '$1  \n$2')
                                  .replace(/@\[Step:\s*(.*?)\]/g, (_, name) => `[${name}](#step-${encodeURIComponent(name.trim())})`)
                                  .replace(/@\[File:\s*(.*?)\]/g, (_, name) => `[${name}](#file-${encodeURIComponent(name.trim())})`)

                                return (
                                  <div className="prose prose-sm max-w-none prose-indigo prose-pre:bg-gray-50 prose-pre:text-gray-800 prose-pre:border prose-pre:border-gray-200">
                                    <ReactMarkdown
                                      remarkPlugins={[remarkGfm]}
                                      rehypePlugins={[rehypeRaw]}
                                      components={{
                                        // eslint-disable-next-line @typescript-eslint/no-unused-vars
                                        a: ({ node: _node, ...props }) => {
                                          const href = props.href || '';
                                          if (href.startsWith('#step-')) {
                                            const name = decodeURIComponent(href.replace('#step-', ''));
                                            return (
                                              <button
                                                onClick={() => handleInternalBadgeClick(name)}
                                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 bg-gray-100 border border-gray-200 rounded text-[10px] font-bold text-gray-900 hover:bg-gray-200 transition-all uppercase tracking-tight transform translate-y-[-1px] ${onBadgeClick ? 'cursor-pointer' : ''}`}
                                              >
                                                <Layers size={10} className="text-gray-500" />
                                                {name}
                                              </button>
                                            );
                                          }
                                          if (href.startsWith('#file-')) {
                                            const fileName = decodeURIComponent(href.replace('#file-', ''));
                                            let Icon = FileIcon;
                                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                            if (fileName.endsWith('.json') || fileName.endsWith('.csv')) Icon = FileJson as any;
                                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                            if (fileName.endsWith('.py') || fileName.endsWith('.js') || fileName.endsWith('.ts')) Icon = FileCode as any;
                                            // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                            if (fileName.endsWith('.png') || fileName.endsWith('.jpg')) Icon = Image as any;

                                            return (
                                              <button
                                                type="button"
                                                onClick={() => onFileClick?.(fileName)}
                                                className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 bg-gray-50 border border-gray-200 rounded text-[10px] font-medium text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer select-none"
                                                title={`Open ${fileName} in editor`}
                                              >
                                                <Icon size={10} className="text-gray-500" />
                                                {fileName}
                                              </button>
                                            );
                                          }
                                          return <a {...props} />;
                                        },
                                        // eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
                                        code: ({ node: _node, inline, className, children, ...props }: any) => {
                                          const match = /language-(\w+)/.exec(className || '')
                                          return !inline && match ? (
                                            <SyntaxHighlighter
                                              {...props}
                                              children={String(children).replace(/\n$/, '')}
                                              // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                              style={oneLight as any}
                                              language={match[1]}
                                              PreTag="div"
                                            />
                                          ) : (
                                            <code {...props} className={className}>
                                              {children}
                                            </code>
                                          )
                                        }
                                      }}
                                    >
                                      {preprocessedText}
                                    </ReactMarkdown>
                                  </div>
                                );
                              })()}
                              {msg.relevantFiles && msg.relevantFiles.length > 0 && (
                                (() => {
                                  const visibleRelevantFiles = filterFrontendVisiblePaths(msg.relevantFiles)
                                  if (visibleRelevantFiles.length === 0) return null
                                  return (
                                    <div className="mt-4 rounded-xl border border-gray-200 bg-slate-50 px-3 py-3">
                                      <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">
                                        Relevant Files
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {visibleRelevantFiles.map((fileName, i) => {
                                          let Icon = FileIcon
                                          // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                          if (fileName.endsWith('.json') || fileName.endsWith('.csv')) Icon = FileJson as any
                                          // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                          if (fileName.endsWith('.py') || fileName.endsWith('.js') || fileName.endsWith('.ts')) Icon = FileCode as any
                                          // eslint-disable-next-line @typescript-eslint/no-explicit-any
                                          if (fileName.endsWith('.png') || fileName.endsWith('.jpg')) Icon = Image as any
                                          return (
                                            <button
                                              key={`${fileName}-${i}`}
                                              type="button"
                                              onClick={() => onFileClick?.(fileName)}
                                              className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 shadow-sm transition-colors hover:bg-gray-100"
                                              title={`Open ${fileName} in editor`}
                                            >
                                              <Icon size={12} className="text-gray-500" />
                                              <span>{fileName}</span>
                                            </button>
                                          )
                                        })}
                                      </div>
                                    </div>
                                  )
                                })()
                              )}
                            </>
                          )
                        })()}
                      </div>
                    )}

                    {/* Suggested Actions */}
                    {msg.role === 'assistant' && msg.suggestedActions && msg.suggestedActions.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-gray-100">
                        <div className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">
                          Suggested Next Steps
                        </div>
                        <div className="flex flex-col gap-2">
                          {msg.suggestedActions.map((action, actionIdx) => {
                            const isSelected = msg.selectedAction === action;
                            const hasSelection = !!msg.selectedAction;

                            return (
                              <button
                                key={actionIdx}
                                disabled={hasSelection}
                                onClick={() => {
                                  if (action === 'Others') {
                                    inputRef.current?.focus();
                                  } else {
                                    sendMessage(action);
                                  }
                                }}
                                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-all flex justify-between items-center
                                ${isSelected
                                    ? 'bg-gray-200 text-gray-900 font-bold border border-gray-300 shadow-sm'
                                    : hasSelection
                                      ? 'bg-gray-50 text-gray-400 border border-gray-100 opacity-60'
                                      : 'bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700'
                                  }
                              `}
                              >
                                <span>{action}</span>
                                {isSelected && <span>✓</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Clarification Questions */}
                    {msg.role === 'assistant' && msg.clarificationQuestions && (
                      <div className="mt-4 pt-3 border-t border-gray-100">
                        <div className="text-sm text-gray-700 mb-3 font-semibold">
                          {msg.clarificationQuestions.question}
                        </div>
                        <div className="flex flex-col gap-2">
                          {msg.clarificationQuestions.options.map((option, optIdx) => {
                            const isSelected = msg.clarificationQuestions?.selectedOption === option;
                            const hasSelection = !!msg.clarificationQuestions?.selectedOption;

                            return (
                              <button
                                key={optIdx}
                                disabled={hasSelection}
                                onClick={() => {
                                  if (option === 'Others') {
                                    inputRef.current?.focus();
                                  } else {
                                    if (onQuestionAnswer) {
                                      onQuestionAnswer('chat-question', option);
                                    } else {
                                      sendMessage(option);
                                    }
                                  }
                                }}
                                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-all flex justify-between items-center
                                ${isSelected
                                    ? 'bg-gray-200 text-gray-900 font-bold border border-gray-300 shadow-sm'
                                    : hasSelection
                                      ? 'bg-gray-50 text-gray-400 border border-gray-100 opacity-60'
                                      : 'bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-700'
                                  }
                              `}
                              >
                                <span>{option}</span>
                                {isSelected && <span>✓</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                  <div className={`text-xs mt-1 ${msg.role === 'user' ? 'text-right text-gray-500' : 'text-left text-gray-500'}`}>
                    {msg.timestamp.toLocaleTimeString()}
                  </div>
                </div>
              </div>
            )
          })}

          {/* Waiting Animation */}
          {isWaiting && (!hasActiveV21Message || viewVersion !== 'v2.1') && (
            <div className="flex gap-3 flex-row items-start animate-in fade-in duration-300">
              <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-green-600 text-white">
                <span className="text-xs font-bold">LLM</span>
              </div>
              <div className="flex flex-col max-w-[85%]">
                <AgentThinkingBubble key={String(isWaiting)} currentActivity={agentActivity} />
              </div>
            </div>
          )}

          <div ref={chatEndRef} />
        </div>
      )
      }

      <div
        className={`w-full max-w-4xl px-4 mx-auto pt-4 pb-8 transition-all duration-500 ease-in-out ${messages.length === 0 ? 'mt-0' : 'mt-4'
          }`}
      >
        <div
          className={`relative border-2 rounded-2xl shadow-xl transition-all px-5 py-4 flex flex-col gap-2 ${
            isRunLocked
              ? 'bg-gray-50 border-gray-200'
              : 'bg-white border-gray-900 focus-within:border-gray-900 focus-within:ring-4 focus-within:ring-gray-100/30'
          }`}
          onClick={() => {
            if (!isRunLocked) inputRef.current?.focus()
          }}
        >
          {/* Context Chips & File Uploads Row */}
          {(attachedContexts.length > 0 || uploadedFiles.length > 0) && (
            <div className="flex flex-wrap gap-2 mb-1">
              {attachedContexts.map((ctx, i) => {
                const isFocused = i === focusedContextIndex;
                const isQuote = ctx.type === 'QUOTE';
                return (
                  <div
                    key={`ctx-${i}`}
                    onClick={() => setFocusedContextIndex(i)}
                    title={ctx.content}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium shadow-sm group cursor-pointer transition-all duration-200 max-w-full
                      ${isFocused
                        ? 'bg-indigo-100 border-indigo-400 text-indigo-900 ring-1 ring-indigo-400'
                        : isQuote
                          ? 'bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100'
                          : 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                      }`}
                  >
                    {isQuote ? (
                      <CornerDownRight size={14} className="text-gray-400 shrink-0" />
                    ) : (
                      <span className={`uppercase tracking-wider text-[10px] font-bold shrink-0 ${isFocused ? 'text-indigo-600' : 'text-indigo-400'}`}>
                        {ctx.type}
                      </span>
                    )}
                    <span className="truncate max-w-[600px]">
                      {isQuote ? `"${ctx.content}"` : ctx.content}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setAttachedContexts(prev => prev.filter((_, idx) => idx !== i));
                        if (focusedContextIndex === i) setFocusedContextIndex(null);
                        if (focusedContextIndex !== null && focusedContextIndex > i) setFocusedContextIndex(focusedContextIndex - 1);
                      }}
                      className={`ml-1 p-0.5 rounded shrink-0 ${isFocused ? 'hover:bg-indigo-200 text-indigo-700' : 'hover:bg-gray-200 text-gray-400 hover:text-gray-700'}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
              {uploadedFiles.map((file, i) => (
                <div key={`file-${i}`} className="flex items-center gap-1.5 px-2 py-1 bg-white rounded-lg border border-gray-200 text-[10px] font-medium text-gray-700 whitespace-nowrap shadow-sm">
                  <FileIcon className="w-3 h-3 text-gray-500" />
                  {file.name}
                  <button onClick={(e) => { e.stopPropagation(); onRemoveFile?.(i); }} className="ml-1 p-0.5 hover:bg-gray-100 rounded">
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-3 w-full">
            {/* Plus Button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (isRunLocked) return;
                onPlusClick?.();
              }}
              disabled={isRunLocked}
              className={`p-2 -ml-2 rounded-full transition-colors shrink-0 ${
                isRunLocked ? 'text-gray-300 cursor-not-allowed' : 'hover:bg-gray-50 text-gray-400'
              }`}
            >
              <Plus size={20} />
            </button>

            {/* Input field */}
            <div
              ref={inputRef}
              contentEditable={!isRunLocked && canSubmit}
              data-placeholder={(focusedContextIndex !== null && attachedContexts[focusedContextIndex])
                ? `Instruction to modify this ${attachedContexts[focusedContextIndex].type}...`
                : isRunLocked
                  ? "Wait for the current run to finish before sending another message"
                  : canSubmit ? "Ask anything" : "Set User ID in Settings before sending a message"}
              onClick={handleInputClick}
              onInput={handleInput}
              onPaste={(e) => {
                if (isRunLocked) {
                  e.preventDefault()
                  return
                }
                e.preventDefault()
                // Always insert as plain text so markdown newlines are preserved
                const text = e.clipboardData.getData('text/plain')
                if (!text) return
                document.execCommand('insertText', false, text)
              }}
              onKeyDown={(e) => {
                if (isRunLocked) {
                  e.preventDefault()
                  return
                }
                // Prevent submission when typing with IME (Input Method Editor)
                if (e.nativeEvent.isComposing || e.keyCode === 229) {
                  return;
                }

                if (e.key === 'Enter') {
                  if (e.shiftKey) {
                    // Let the default behavior happen (insert newline)
                    return;
                  }

                  // Otherwise send message
                  e.preventDefault()

                  // Ensure we get the latest text from the contentEditable element
                  const currentText = e.currentTarget.innerText || e.currentTarget.textContent || "";

                  if (!currentText.trim() && attachedContexts.length === 0) return;

                  let finalMessage = currentText;
                  if (attachedContexts.length > 0) {
                    const contextStr = attachedContexts.map(c => `[CONTEXT: ${c.type}]\n${c.content}`).join('\n\n');
                    finalMessage = `${contextStr}\n\n${currentText}`;
                  }

                  // Clear input completely
                  if (inputRef.current) {
                    inputRef.current.innerHTML = "";
                  }
                  setInputMessage('');
                  sendMessage(finalMessage);
                  setAttachedContexts([]);
                  setFocusedContextIndex(null);
                }
              }}
              className={`flex-1 focus:outline-none min-h-[24px] max-h-48 overflow-y-auto whitespace-pre-wrap empty:before:content-[attr(data-placeholder)] empty:before:text-gray-400 bg-transparent mb-1.5 ${
                isRunLocked ? 'text-gray-400 cursor-not-allowed' : 'text-gray-800'
              }`}
            />

            {/* Action Button */}
            <div className="flex items-center self-end mb-1">
              {onPauseToggle && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!isWaiting && !isPaused) return;
                    onPauseToggle();
                  }}
                  disabled={!isWaiting && !isPaused}
                  className={`p-2 rounded-full transition-all duration-300 shadow-sm mr-1 ${(!isWaiting && !isPaused)
                      ? 'bg-gray-100 text-gray-300 cursor-not-allowed'
                      : isPaused
                        ? 'bg-amber-100 text-amber-700 hover:bg-amber-200'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  title={isPaused ? 'Resume pipeline' : 'Pause pipeline'}
                >
                  {isPaused ? <Play size={16} /> : <Pause size={16} />}
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (isRunLocked || (!inputMessage.trim() && attachedContexts.length === 0)) return;

                  let finalMessage = inputMessage;
                  if (attachedContexts.length > 0) {
                    const contextStr = attachedContexts.map(c => `[CONTEXT: ${c.type}]\n${c.content}`).join('\n\n');
                    finalMessage = `${contextStr}\n\n${inputMessage}`;
                  }

                  setInputMessage('');
                  sendMessage(finalMessage);
                  setAttachedContexts([]);
                  setFocusedContextIndex(null);
                }}
                disabled={isRunLocked || !canSubmit || (!inputMessage.trim() && attachedContexts.length === 0)}
                className={`p-2 rounded-full transition-all duration-300 shadow-sm
                ${(isRunLocked || !canSubmit || (!inputMessage.trim() && attachedContexts.length === 0)) ? 'bg-gray-100 text-gray-300' : 'bg-black text-white hover:scale-105 active:scale-95'}
              `}
              >
                <Send size={18} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div >
  )
}

export type { ChatMessage }
