import { useState, useEffect, useRef, useCallback } from 'react'
import { Files, Command, Play, Settings } from 'lucide-react'
import CustomSelect from './components/CustomSelect'
import ProjectFileSystem from './components/FileSystem'
import { PipelineStep, ChatMessage, EnrichedStep, GranularityLevel, DiLLSStep, DiLLSOperation, V2AgentEvent } from './types'
import ChatBox, { StructuredUserMessage } from './components/ChatBox'
import Modal from './components/Modal'
import { StepAnalysisCard } from './components/StepAnalysisCard'
// No StepChart or StatusBadge here since they are unused
import FileUpload from './components/FileUpload'
import BehaviorInteractionMockup from './components/BehaviorInteractionMockup'
import { PlainChatReplyMockup, ReviseChatPromptMockup, VerifyContextMenuMockup } from './components/mockup'
import { trackSystemLog, trackUserAction } from './utils/userActionTracker'
import { AlertTriangle, Download, Send, Terminal, Code, Image as ImageIcon, File as FileIcon } from 'lucide-react';
import * as htmlToImage from 'html-to-image';

interface UserActionEvent {
  action: string
  payload: Record<string, unknown>
  ts: string
}

type DatasetSessionMap = Record<string, string>
type ClaudeModelChoice = 'claude-opus-4-6' | 'claude-haiku-4-5'

function getStoredClaudeModel(): ClaudeModelChoice {
  const stored = localStorage.getItem('muse_claude_model')
  return stored === 'claude-haiku-4-5' ? 'claude-haiku-4-5' : 'claude-opus-4-6'
}

interface SavedSessionEntry {
  session_id: string
  updated_at: number
}

interface SessionDialogEntry {
  id: string
  role: string
  actor: string
  content: string
  metadata?: Record<string, unknown>
}

interface SessionStepEntry {
  order: number
  step_name: string
  l1?: EnrichedStep['granularityData']['l1_outcome']
  l2?: string
  l3?: string[]
  l4?: EnrichedStep['granularityData']['l4_operation']
  l5?: EnrichedStep['granularityData']['l5_trace']
}

interface SessionSnapshotResponse {
  session_id: string
  dialog: SessionDialogEntry[]
  steps: SessionStepEntry[]
}

function formatSessionOptionLabel(session: SavedSessionEntry) {
  const stamp = Number.isFinite(session.updated_at)
    ? new Date(session.updated_at * 1000).toLocaleString()
    : 'Unknown time'
  return `${session.session_id} · ${stamp}`
}

const CLAUDE_MODEL_OPTIONS: Array<{ value: ClaudeModelChoice; label: string }> = [
  { value: 'claude-opus-4-6', label: 'Opus' },
  { value: 'claude-haiku-4-5', label: 'Haiku' },
]




// --- Mock Data: Semantic Naming (high-level intent) ---
const MOCK_PIPELINE: PipelineStep[] = [
  {
    agent: 'Data Seeker',
    purpose: 'Analyze Data Source',
    order: 1
  },
  {
    agent: 'VisWizard',
    purpose: 'Explore Distribution',
    order: 2
  },
  {
    agent: 'FeatureForge',
    purpose: 'Engineer Features',
    order: 3
  }
]

function isImageUpload(file: File) {
  if ((file.type || '').startsWith('image/')) return true
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(file.name)
}

function BrowserImageFrame({ src, title }: { src: string; title: string }) {
  return (
    <div className="inline-block max-w-full rounded-[18px] overflow-hidden border border-[#b8c4d1] bg-white">
      <div className="h-[34px] bg-white border-b border-[#d9dee6] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0">
          <span className="w-[13px] h-[13px] rounded-full bg-[#ff625c]" />
          <span className="w-[13px] h-[13px] rounded-full bg-[#ffc83d]" />
          <span className="w-[13px] h-[13px] rounded-full bg-[#31c94f]" />
        </div>
        <div className="max-w-[50%] truncate rounded-full bg-[#f6f8fb] border border-[#dde3ea] px-3 py-0.5 text-[10px] font-semibold text-[#556273]">
          {title}
        </div>
      </div>
      <div className="bg-white">
        <img src={src} alt={title} className="block w-full h-auto max-h-[64vh] object-contain bg-white" />
      </div>
    </div>
  )
}

function parseMockupOptionBlocks(text: string) {
  return text
    .split(/\n\s*\n/)
    .map((option) => option.trim())
    .filter(Boolean)
}

const FAKE_UI_WARNING_ANNOTATION = [
  'The agent said it would generate a data quality report, but no such report is shown.',
]

const FAKE_UI_DATA_CLEANING_STEP: EnrichedStep = {
  id: 'fake-data-cleaning-step',
  agent: 'Data Cleaning Agent',
  purpose: 'Data Cleaning',
  order: 3,
  granularityData: {
    l1_outcome: {
      label: 'Data Cleaning',
      status: 'success',
      warnings: [],
    },
    l2_strategy:
      'The dataset was cleaned by removing 5 duplicates, imputing 90 missing years of experience and 90 categorical missing values, capping outliers in delivery time, and standardizing text features, resulting in a robust 1,000-row dataset ready for modeling.',
    l3_tactics: [
      'Write Cleaning Script',
      'Execute Cleaning',
      'Document Findings',
    ],
    l4_operation: [
      {
        tactic_index: 1,
        action: 'Wrote stage3_clean_data.py to implement duplicate removal, categorical imputation, outlier capping, and data standardization.',
        files: ['stage3_clean_data.py'],
      },
      {
        tactic_index: 2,
        action: 'Executed stage3_clean_data.py on Food_Delivery_Times.csv, producing data_cleaned.csv with 1,000 rows.',
        files: ['stage3_clean_data.py', 'Food_Delivery_Times.csv', 'data_cleaned.csv'],
      },
      {
        tactic_index: 3,
        action: 'Generated data_cleaning_report.md summarizing cleaning actions and cleaned feature distributions.',
        files: ['data_cleaning_report.md'],
      },
    ],
    l5_trace: {
      logs: [
        'Todos have been modified successfully.',
        'Launching skill: ds-cleaning',
        'Script written.',
        'Original shape: (1005, 9)',
        'Dropped 5 full-row duplicates -> 1000 rows',
        'Report written.',
      ],
    },
  },
}

function App() {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [inputMessage, setInputMessage] = useState('')
  const [pendingVerifyRef, setPendingVerifyRef] = useState<{ filePath: string; selection: string } | null>(null)
  // True only while we are waiting for a session id we actually asked the
  // backend to create. Guards against silently switching the UI away from a
  // session that still holds the user's files.
  const expectNewSessionRef = useRef(true)
  const [isConnected, setIsConnected] = useState(false)
  const [agentStatus, setAgentStatus] = useState('idle')
  const [pipeline, setPipeline] = useState<PipelineStep[]>([])
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false)
  const [isFakeUiModalOpen, setIsFakeUiModalOpen] = useState(false)
  const [fakeUiMockup, setFakeUiMockup] = useState<string>('1')
  const [fakeUiGranularity, setFakeUiGranularity] = useState<GranularityLevel>(5)
  const [fakeUiAnnotateWarning, setFakeUiAnnotateWarning] = useState(false)
  const [fakeUiWarningOffset, setFakeUiWarningOffset] = useState(174)
  const [fakeUiStepTitle, setFakeUiStepTitle] = useState(FAKE_UI_DATA_CLEANING_STEP.granularityData.l1_outcome.label)
  const [fakeUiWarningDraft, setFakeUiWarningDraft] = useState(FAKE_UI_WARNING_ANNOTATION.join('\n'))
  const [fakeUiVerifyFilePath, setFakeUiVerifyFilePath] = useState('backend/claude_working/sandbox/1/demo/stage3_clean_data.py')
  const [fakeUiVerifyQuestion, setFakeUiVerifyQuestion] = useState('What would you like me to verify in stage3_clean_data.py?')
  const [fakeUiVerifyOptionsDraft, setFakeUiVerifyOptionsDraft] = useState('Check whether missing value handling is correct\nCheck whether outlier capping is too aggressive\nCheck whether categorical encoding is preserved')
  const [fakeUiVerifyReply, setFakeUiVerifyReply] = useState('I already recomputed the R2 and got a similar result.')
  const [fakeUiReviseWarningDraft, setFakeUiReviseWarningDraft] = useState('Aggressive Data Removal operation removes rows with partial history too early, which may discard useful time-series signal.')
  const [fakeUiReviseQuestion, setFakeUiReviseQuestion] = useState('How would you like me to revise?')
  const [fakeUiReviseOptionsDraft, setFakeUiReviseOptionsDraft] = useState('Keep rows with partial history\n\nDrop rows only when all derived time-series features are unavailable\n\nImpute missing lag/rolling feature values before training')
  const [fakeUiReviseCustomPlan, setFakeUiReviseCustomPlan] = useState('')
  const [fakeUiWarningReplyTitle, setFakeUiWarningReplyTitle] = useState('Why this warning appeared')
  const [fakeUiWarningAskPrompt, setFakeUiWarningAskPrompt] = useState('Ask about warnings in "Feature Engineering"')
  const [fakeUiWarningReplyBody, setFakeUiWarningReplyBody] = useState('This warning appeared because the feature engineering script multiplies categorical codes to create an interaction feature. Those codes are arbitrary numeric labels, so multiplying them creates fake distances and collisions instead of representing a real categorical interaction.')
  const [fakeUiWarningRelevantFilesDraft, setFakeUiWarningRelevantFilesDraft] = useState('objective_dataset_report.md\nbackend_preflight_dataset_summary.md\nprogress_check_report.md')
  const [fakeUiBackgroundTitle, setFakeUiBackgroundTitle] = useState('Why this warning appeared')
  const [fakeUiBackgroundSubtitle, setFakeUiBackgroundSubtitle] = useState('The use of dropna() at line 18 may indiscriminately discard early-series rows, potentially removing data that remains valuable for downstream modeling.')
  const [fakeUiBackgroundHint, setFakeUiBackgroundHint] = useState('feature_engineering.py')
  const [fakeUiVerifyContextFile, setFakeUiVerifyContextFile] = useState('stage5_feature_engineering.py')
  const [fakeUiVerifyContextSelection, setFakeUiVerifyContextSelection] = useState('df["lag_7"] = df.groupby("store_id")["sales"].shift(7)')
  const [fakeUiImageIndex, setFakeUiImageIndex] = useState(0)
  const [fakeUiImageUrl, setFakeUiImageUrl] = useState<string | null>(null)
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([])
  const [isPaused, setIsPaused] = useState(false)
  const [isRunning, setIsRunning] = useState(false)
  const [isPlanning, setIsPlanning] = useState(false)
  const [stepIndex, setStepIndex] = useState(0)
  const [subStep, setSubStep] = useState(0)
  const [globalLevel] = useState<GranularityLevel>(1)
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(640)
  const [isSidebarResizing, setIsSidebarResizing] = useState(false)
  const [demoStep, setDemoStep] = useState(0)  // Tracks demo conversation stage: 0=initial, 1=after suggestions

  // Dataset State
  const [datasets, setDatasets] = useState<string[]>([])
  const [selectedDataset, setSelectedDataset] = useState<string>('')

  // User ID (required for session; persisted in localStorage)
  const [userId, setUserId] = useState<string>(() => localStorage.getItem('muse_user_id') ?? '')
  const [selectedClaudeModel, setSelectedClaudeModel] = useState<ClaudeModelChoice>(() => getStoredClaudeModel())

  // Settings State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [showPlan] = useState(true) // L2: Strategy
  const [showCoT, setShowCoT] = useState(true)   // L3: Tactics
  const [showCode, setShowCode] = useState(true)
  const [showLogs, setShowLogs] = useState(true)  // L4: Operation, L5: Trace
  const [userActionEvents, setUserActionEvents] = useState<UserActionEvent[]>([])
  const [persistedUserActionEvents, setPersistedUserActionEvents] = useState<UserActionEvent[]>([])
  const [showUserActionPanel, setShowUserActionPanel] = useState(false)
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null)
  const [datasetSessions, setDatasetSessions] = useState<DatasetSessionMap>({})
  const [savedSessions, setSavedSessions] = useState<SavedSessionEntry[]>([])
  const [selectedSavedSessionId, setSelectedSavedSessionId] = useState('')
  const [telemetryError, setTelemetryError] = useState<string | null>(null)
  const [requestedEditorFile, setRequestedEditorFile] = useState<string | null>(null)
  const [requestedEditorFileNonce, setRequestedEditorFileNonce] = useState(0)
  const [fileRefreshToken, setFileRefreshToken] = useState(0)

  const wsRef = useRef<WebSocket | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const demoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const v2MsgIdRef = useRef<string | null>(null)

  // -- Fake UI Refs & Download --
  const mockup1Ref = useRef<HTMLDivElement>(null)
  const mockup2Ref = useRef<HTMLDivElement>(null)
  const mockup3Ref = useRef<HTMLDivElement>(null)
  const mockup4Ref = useRef<HTMLDivElement>(null)
  const mockup5Ref = useRef<HTMLDivElement>(null)
  const mockup6Ref = useRef<HTMLDivElement>(null)
  const mockup7Ref = useRef<HTMLDivElement>(null)

  const handleDownloadImage = async (ref: React.RefObject<HTMLDivElement>, filename: string) => {
    if (!ref.current) return;
    try {
      // Capture 3x resolution for high quality crops, disable cache to avoid style artifacts
      htmlToImage.toPng(ref.current, { cacheBust: true, pixelRatio: 3 })
        .then((dataUrl) => {
          const link = document.createElement('a');
          link.download = `${filename}_${Date.now()}.png`;
          link.href = dataUrl;
          link.click();
        })
        .catch((err) => {
          console.error(err);
        });
    } catch (err) {
      console.error('Failed to export image', err);
    }
  };

  const uploadedImageFiles = uploadedFiles.filter(isImageUpload)
  const selectedFakeUiImage = uploadedImageFiles[fakeUiImageIndex] || uploadedImageFiles[0] || null

  useEffect(() => {
    if (fakeUiImageIndex < uploadedImageFiles.length) return
    setFakeUiImageIndex(0)
  }, [fakeUiImageIndex, uploadedImageFiles.length])

  useEffect(() => {
    if (!selectedFakeUiImage) {
      setFakeUiImageUrl(null)
      return
    }
    const nextUrl = URL.createObjectURL(selectedFakeUiImage)
    setFakeUiImageUrl(nextUrl)
    return () => {
      URL.revokeObjectURL(nextUrl)
    }
  }, [selectedFakeUiImage])

  const fakeUiWarningList = fakeUiWarningDraft
    .split('\n')
    .map((warning) => warning.trim())
    .filter(Boolean)
  const fakeUiVerifyOptions = fakeUiVerifyOptionsDraft
    .split('\n')
    .map((option) => option.trim())
    .filter(Boolean)
  const fakeUiReviseOptions = parseMockupOptionBlocks(fakeUiReviseOptionsDraft)
  const fakeUiWarningRelevantFiles = fakeUiWarningRelevantFilesDraft
    .split('\n')
    .map((file) => file.trim())
    .filter(Boolean)
  const fakeUiStepAnalysis: EnrichedStep = {
    ...FAKE_UI_DATA_CLEANING_STEP,
    granularityData: {
      ...FAKE_UI_DATA_CLEANING_STEP.granularityData,
      l1_outcome: {
        ...FAKE_UI_DATA_CLEANING_STEP.granularityData.l1_outcome,
        label: fakeUiStepTitle.trim() || FAKE_UI_DATA_CLEANING_STEP.granularityData.l1_outcome.label,
        status: fakeUiAnnotateWarning ? 'warning' : 'success',
        warnings: fakeUiAnnotateWarning ? fakeUiWarningList : [],
        revision_suggestions: fakeUiAnnotateWarning && fakeUiWarningList.length > 0
          ? ['Verify the missing artifact and regenerate the report before marking this step complete.']
          : [],
      },
    },
  }

  // --- Demo Runner ---
  const [viewVersion, setViewVersion] = useState<'v1' | 'v2.1' | 'v3'>('v3')
  const [agentActivity, setAgentActivity] = useState('')
  const [museUiState, setMuseUiState] = useState<'idle' | 'answering' | 'done'>('idle')
  const viewVersionRef = useRef<'v1' | 'v2.1' | 'v3'>('v3')
  const currentSessionIdRef = useRef<string | null>(null)
  const selectedDatasetRef = useRef<string>('')
  const userIdRef = useRef<string>('')
  const selectedClaudeModelRef = useRef<ClaudeModelChoice>('claude-opus-4-6')
  const pendingTelemetryRef = useRef<UserActionEvent[]>([])
  const reviseMsgIdRef = useRef<string | null>(null)  // message block to reuse on revise
  const pendingReviseRef = useRef<{
    stepTitle: string
    stepOrder: number
    warnings: string[]
    targetMsgId: string | null
  } | null>(null)
  useEffect(() => { viewVersionRef.current = viewVersion }, [viewVersion])
  useEffect(() => { currentSessionIdRef.current = currentSessionId }, [currentSessionId])
  useEffect(() => { selectedDatasetRef.current = selectedDataset }, [selectedDataset])
  useEffect(() => { userIdRef.current = userId }, [userId])
  useEffect(() => { selectedClaudeModelRef.current = selectedClaudeModel }, [selectedClaudeModel])
  useEffect(() => {
    if (userId) localStorage.setItem('muse_user_id', userId)
    else localStorage.removeItem('muse_user_id')
  }, [userId])
  useEffect(() => {
    localStorage.setItem('muse_claude_model', selectedClaudeModel)
  }, [selectedClaudeModel])
  useEffect(() => {
    if (!userId) {
      setDatasetSessions({})
      setSavedSessions([])
      setSelectedSavedSessionId('')
      return
    }
    try {
      const raw = localStorage.getItem(`muse_dataset_sessions:${userId}`)
      setDatasetSessions(raw ? JSON.parse(raw) as DatasetSessionMap : {})
    } catch {
      setDatasetSessions({})
    }
  }, [userId])
  useEffect(() => {
    if (!userId) return
    localStorage.setItem(`muse_dataset_sessions:${userId}`, JSON.stringify(datasetSessions))
  }, [datasetSessions, userId])
  const persistUserActionEvent = useCallback(async (detail: UserActionEvent, sessionId: string | null) => {
    try {
      const res = await fetch('http://localhost:8000/api/user-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: detail.action,
          payload: detail.payload,
          ts: detail.ts,
          session_id: sessionId,
          user_id: userId || undefined,
        }),
      })
      if (!res.ok) {
        setTelemetryError(`POST /api/user-actions failed (${res.status})`)
        return
      }
      setTelemetryError(null)
      // Keep persisted panel in sync without requiring manual refresh.
      setPersistedUserActionEvents(prev => [...prev, detail].slice(-200))
    } catch {
      setTelemetryError('POST /api/user-actions failed (network)')
    }
  }, [userId])
  const persistUserActionEventRef = useRef(persistUserActionEvent)
  useEffect(() => { persistUserActionEventRef.current = persistUserActionEvent }, [persistUserActionEvent])
  const refreshPersistedUserActionsRef = useRef<() => Promise<void>>(async () => {})

  const refreshSavedSessions = useCallback(async () => {
    if (!userId) {
      setSavedSessions([])
      return
    }
    try {
      const params = new URLSearchParams({ user_id: userId })
      const res = await fetch(`http://localhost:8000/api/sessions?${params}`)
      if (!res.ok) return
      const data = await res.json()
      setSavedSessions(Array.isArray(data.sessions) ? data.sessions : [])
    } catch {
      setSavedSessions([])
    }
  }, [userId])

  const buildHydratedMessages = useCallback((snapshot: SessionSnapshotResponse): ChatMessage[] => {
    const baseTime = Date.now()
    const hydrated: ChatMessage[] = []

    const sortedSteps = [...(snapshot.steps || [])].sort((a, b) => (a.order || 0) - (b.order || 0))
    if (sortedSteps.length > 0) {
      hydrated.push({
        id: `rehydrated-steps-${snapshot.session_id}`,
        role: 'assistant',
        content: `Restored flow from session ${snapshot.session_id}.`,
        timestamp: new Date(baseTime),
        qaPairs: sortedSteps.map((step) => ({
          question: `${step.order}. ${step.step_name}`,
          answer: '',
          references: [],
          linkedStep: {
            id: `rehydrated-step-${step.order}`,
            agent: step.step_name,
            purpose: step.step_name,
            order: step.order,
            granularityData: {
              l1_outcome: step.l1 ?? { label: step.step_name, status: 'success', warnings: [] },
              l2_strategy: step.l2 ?? '',
              l3_tactics: Array.isArray(step.l3) ? step.l3 : [],
              l4_operation: Array.isArray(step.l4) ? step.l4 : [],
              l5_trace: step.l5 && typeof step.l5 === 'object' ? step.l5 : { thoughts: undefined, code_files: [], logs: [] },
              loading: false,
            },
          },
        })),
      })
    }

    for (const [index, entry] of (snapshot.dialog || []).entries()) {
      const role = entry.role === 'user' ? 'user' : 'assistant'
      const metadata = entry.metadata && typeof entry.metadata === 'object' ? entry.metadata : {}
      const relevantFiles = Array.isArray(metadata.relevant_files)
        ? metadata.relevant_files.map((file) => String(file).trim()).filter(Boolean)
        : []
      if (!entry.content?.trim() && relevantFiles.length === 0) continue
      hydrated.push({
        id: entry.id || `rehydrated-dialog-${index}`,
        role,
        content: entry.content || '',
        relevantFiles,
        timestamp: new Date(baseTime + (index + 1) * 1000),
      })
    }

    return hydrated
  }, [])

  const hydrateSession = useCallback(async (sessionId: string) => {
    if (!sessionId || !userId) return
    try {
      const params = new URLSearchParams({ user_id: userId })
      const res = await fetch(`http://localhost:8000/api/sessions/${encodeURIComponent(sessionId)}/snapshot?${params}`)
      if (!res.ok) throw new Error(`Failed to load session snapshot (${res.status})`)
      const snapshot = await res.json() as SessionSnapshotResponse
      setSelectedSavedSessionId(sessionId)
      setCurrentSessionId(sessionId)
      currentSessionIdRef.current = sessionId
      setChatMessages(buildHydratedMessages(snapshot))
      setInputMessage('')
      setPendingVerifyRef(null)
      setAgentActivity('')
      setAgentStatus('idle')
      setMuseUiState('idle')
      setIsPaused(false)
      setPersistedUserActionEvents([])
      setFileRefreshToken(prev => prev + 1)
      const matchedDataset = Object.entries(datasetSessions).find(([, savedSessionId]) => savedSessionId === sessionId)?.[0]
      if (matchedDataset) {
        setSelectedDataset(matchedDataset)
      }
      if (showUserActionPanel) {
        setTimeout(() => { void refreshPersistedUserActionsRef.current() }, 0)
      }
    } catch (err) {
      console.error('Failed to hydrate session', err)
    }
  }, [buildHydratedMessages, datasetSessions, showUserActionPanel, userId])
  useEffect(() => {
    void refreshSavedSessions()
  }, [refreshSavedSessions])

  const mergeRichArtifacts = (base: unknown, incomingImages: string[]) => {
    if (!base || typeof base !== 'object') {
      return incomingImages.length > 0 ? { images: incomingImages } : undefined
    }
    const merged = { ...(base as Record<string, unknown>) }
    if (incomingImages.length > 0) {
      merged.images = incomingImages
    }
    return merged
  }

  const flushPendingTelemetry = useCallback((sessionId: string) => {
    if (!pendingTelemetryRef.current.length) return
    const pending = [...pendingTelemetryRef.current]
    pendingTelemetryRef.current = []
    pending.forEach(evt => {
      void persistUserActionEvent(evt, sessionId)
    })
  }, [persistUserActionEvent])

  const prepareFreshTelemetrySession = useCallback(() => {
    currentSessionIdRef.current = null
    pendingTelemetryRef.current = []
    setCurrentSessionId(null)
    setPersistedUserActionEvents([])
  }, [])

  const handleIncomingSession = useCallback((sessionId: string | null) => {
    const current = currentSessionIdRef.current
    if (sessionId && current && sessionId !== current && !expectNewSessionRef.current) {
      // The backend handed us a different session than the one we are showing,
      // but the user never asked to start a new run. Keep the current session
      // so its files stay visible instead of flipping to an empty sandbox.
      trackUserAction('unexpected_session_switch_ignored', { from: current, to: sessionId })
      return
    }
    expectNewSessionRef.current = false
    setCurrentSessionId(sessionId)
    currentSessionIdRef.current = sessionId
    setSelectedSavedSessionId(sessionId || '')
    if (sessionId && selectedDatasetRef.current) {
      setDatasetSessions(prev => ({ ...prev, [selectedDatasetRef.current]: sessionId }))
    }
    if (sessionId) flushPendingTelemetry(sessionId)
    void refreshSavedSessions()
    if (showUserActionPanel) {
      setTimeout(() => { void refreshPersistedUserActionsRef.current() }, 0)
    }
  }, [flushPendingTelemetry, refreshSavedSessions, showUserActionPanel])

  useEffect(() => {
    // Keep telemetry panel hidden unless user is actively in Settings.
    if (!isSettingsOpen) setShowUserActionPanel(false)
  }, [isSettingsOpen])

  useEffect(() => {
    if (!isSidebarResizing) return

    const handleMouseMove = (event: MouseEvent) => {
      const maxWidth = Math.max(320, Math.floor(window.innerWidth * 0.72))
      const nextWidth = Math.min(Math.max(event.clientX, 320), maxWidth)
      setSidebarWidth(nextWidth)
    }

    const handleMouseUp = () => {
      setIsSidebarResizing(false)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [isSidebarResizing])

  const runDemo = () => {
    if (demoIntervalRef.current) clearInterval(demoIntervalRef.current)
    setPipeline([MOCK_PIPELINE[0]])
    setAgentStatus('executing')
    setChatMessages([])
    setStepIndex(0)
    setSubStep(0)
    setIsPaused(false)
    setIsRunning(true)
    setIsPlanning(false)
  }

  // --- Handle hybrid question answer ---
  const handleQuestionAnswer = (_stepId: string, answer: string) => {
    console.log(`User answered "${answer}"`);

    setChatMessages(prev => {
      // Find and update the message with clarification questions
      // We want to KEEP it, but make it static (text only)
      // Find and update the message with clarification questions
      const updatedMessages = prev.map(m => {
        if (m.clarificationQuestions && !m.clarificationQuestions.selectedOption) {
          return {
            ...m,
            clarificationQuestions: {
              ...m.clarificationQuestions,
              selectedOption: answer
            }
          };
        }
        return m;
      });

      // Add the User's Answer to history
      return [...updatedMessages, {
        id: `answer-${Date.now()}`,
        role: 'user',
        content: answer,
        timestamp: new Date()
      }];
    });

    // Stage 2: User answers execution preference -> Show Updated Plan
    if (demoStep === 2) {
      setTimeout(() => {
        const mockUpdatedStep: EnrichedStep = {
          ...MOCK_PIPELINE[0],
          id: `step-updated-${Date.now()}`,
          granularityData: {
            l1_outcome: { label: "Execution Plan Ready", status: "success", suggestions: [] },
            l2_strategy: "Execute training using the automated run script as requested.",
            l3_tactics: ["Grant Permissions", "Execute Script", "Monitor Logs"],
            l4_operation: [
              { action: "chmod +x run.sh", files: ["run.sh"] },
              { action: "./run.sh --bg", files: ["logs/train.log"] }
            ],
            l5_trace: {
              thoughts: "User selected the automated run script. This will streamline the process by setting up the virtual environment and kicking off the training loop in one go.",
              code: "subprocess.run(['./run.sh'], check=True)",
              logs: ["[INFO] Starting run.sh...", "[INFO] Environment setup complete"]
            }
          }
        };

        const assistantMsg: ChatMessage = {
          id: Date.now().toString(),
          content: "Understood. I've updated the plan to use the automated script. Here is the execution workflow:",
          role: 'assistant',
          timestamp: new Date(),
          qaPairs: [{
            question: "Execution Strategy",
            answer: "Running via run.sh (Automated)",
            references: [],
            linkedStep: mockUpdatedStep
          }]
        }
        setChatMessages(prev => [...prev, assistantMsg])
        setAgentStatus('idle')
        setDemoStep(0)
      }, 1000)
    }
  }

  // --- Fetch Datasets ---
  useEffect(() => {
    fetch('http://localhost:8000/api/datasets')
      .then(res => res.json())
      .then(data => {
        setDatasets(data.datasets || [])
        if (data.datasets && data.datasets.length > 0) {
          setSelectedDataset(data.datasets[0])
        }
      })
      .catch(err => console.error("Error fetching datasets:", err))
  }, [])

  useEffect(() => {
    if (!userId) {
      setCurrentSessionId(null)
    }
  }, [userId])

  useEffect(() => {
    setCurrentSessionId(selectedDataset ? (datasetSessions[selectedDataset] || null) : null)
    setSelectedSavedSessionId(selectedDataset ? (datasetSessions[selectedDataset] || '') : '')
    setPersistedUserActionEvents([])
  }, [datasetSessions, selectedDataset])

  // Send user_id to backend when userId changes and ws is connected
  useEffect(() => {
    if (museUiState !== 'done') return
    const t = window.setTimeout(() => setMuseUiState('idle'), 1400)
    return () => window.clearTimeout(t)
  }, [museUiState])

  useEffect(() => {
    if (userId && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'init', user_id: userId }))
    }
  }, [userId])

  // Collect frontend interaction telemetry emitted by trackUserAction()
  useEffect(() => {
    const handler = (evt: Event) => {
      const customEvt = evt as CustomEvent<UserActionEvent>
      const detail = customEvt.detail
      if (!detail || !detail.action || !detail.ts) return
      setUserActionEvents(prev => {
        const next = [...prev, detail]
        // Keep recent history bounded for UI responsiveness.
        return next.slice(-200)
      })
      const sid = currentSessionIdRef.current
      if (sid) {
        void persistUserActionEventRef.current(detail, sid)
      } else {
        // queue early events (typing/send before v3 session init)
        pendingTelemetryRef.current.push(detail)
      }
    }
    window.addEventListener('app:user-action', handler as EventListener)
    return () => window.removeEventListener('app:user-action', handler as EventListener)
  }, [])

  const refreshPersistedUserActions = useCallback(async () => {
    if (!currentSessionId) return
    try {
      const params = new URLSearchParams({ limit: '200' })
      if (userId) params.set('user_id', userId)
      const res = await fetch(`http://localhost:8000/api/user-actions/${encodeURIComponent(currentSessionId)}?${params}`)
      if (!res.ok) {
        setTelemetryError(`GET /api/user-actions failed (${res.status})`)
        return
      }
      const data = await res.json()
      setPersistedUserActionEvents(data.events || [])
      setTelemetryError(null)
    } catch {
      setTelemetryError('GET /api/user-actions failed (network)')
    }
  }, [currentSessionId, userId])
  useEffect(() => {
    refreshPersistedUserActionsRef.current = refreshPersistedUserActions
  }, [refreshPersistedUserActions])

  const sendPipelineControl = async (action: 'pause' | 'cancel' | 'resume') => {
    if (!currentSessionIdRef.current) return false
    try {
      const res = await fetch('http://localhost:8000/api/pipeline-control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: currentSessionIdRef.current, action }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  const getVisibleUserActionEvents = () => (
    persistedUserActionEvents.length > 0 ? persistedUserActionEvents : userActionEvents
  )

  const downloadUserActionLogs = () => {
    const events = getVisibleUserActionEvents()
    if (events.length === 0) return
    try {
      const body = events.map(evt => JSON.stringify(evt)).join('\n')
      const blob = new Blob([body], { type: 'application/x-ndjson;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const sid = currentSessionId ? currentSessionId.slice(0, 8) : 'local'
      anchor.href = url
      anchor.download = `user_actions_${sid}_${stamp}.jsonl`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      URL.revokeObjectURL(url)
      setTelemetryError(null)
    } catch {
      setTelemetryError('Download user action logs failed')
    }
  }

  useEffect(() => {
    if (showUserActionPanel && currentSessionId) {
      refreshPersistedUserActions()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showUserActionPanel, currentSessionId])

  // --- Execution Loop ---
  useEffect(() => {
    if (!isRunning || isPaused || isPlanning) return

    const interval = setInterval(() => {
      if (!MOCK_PIPELINE[stepIndex]) return

      const currentAgent = MOCK_PIPELINE[stepIndex]

      if (subStep >= 3) {
        const nextIndex = stepIndex + 1

        if (nextIndex < MOCK_PIPELINE.length) {
          setIsPlanning(true)
          setTimeout(() => {
            setPipeline(prev => {
              if (prev.find(p => p.order === MOCK_PIPELINE[nextIndex].order)) return prev
              return [...prev, MOCK_PIPELINE[nextIndex]]
            })
            setStepIndex(nextIndex)
            setSubStep(0)
            setIsPlanning(false)
          }, 1500)
        } else {
          setStepIndex(nextIndex)
        }
      } else {
        // At subStep 1, show active step (Running State)
        if (subStep === 1 && stepIndex === 0) {
          const activeStep: EnrichedStep = {
            ...currentAgent,
            id: `step-${stepIndex}-active`,
            granularityData: {
              l1_outcome: {
                label: currentAgent.purpose,
                status: 'active',
              },
              l2_strategy: `Analyzing data for ${currentAgent.purpose}...`,
              l3_tactics: ["Loading Data...", "Checking Schema..."],
              l4_operation: [
                { action: "Reading dataset.csv...", files: ["dataset.csv"] }
              ],
              l5_trace: {
                logs: ["[INFO] Loading dataset..."]
              }
            }
          };

          // Add step card to chat
          setChatMessages(prev => {
            const executionMsgIndex = prev.findIndex(m => m.id === 'execution-analysis');
            const newQAPair = {
              question: `${stepIndex + 1}. ${currentAgent.purpose}`,
              answer: "",
              references: [],
              linkedStep: activeStep
            };

            const newMsgs = [...prev];
            if (executionMsgIndex === -1) {
              newMsgs.push({
                id: 'execution-analysis',
                content: "### Agent Execution Analysis\nConsolidated view of all analytical steps taken by the multi-agent system:",
                role: 'assistant',
                timestamp: new Date(),
                qaPairs: [newQAPair]
              });
            } else {
              const existing = newMsgs[executionMsgIndex];
              let updatedPairs = [...(existing.qaPairs || [])];
              updatedPairs = updatedPairs.filter(p => !p.linkedStep?.id.startsWith(`step-${stepIndex}`));
              updatedPairs.push(newQAPair);
              newMsgs[executionMsgIndex] = { ...existing, qaPairs: updatedPairs };
            }
            return newMsgs;
          });
          // Proceed automatically without awaiting answer
        }

        // At subStep 2, show completed step (Success State)
        if (subStep === 2) {
          const mockEnrichedStep: EnrichedStep = {
            ...currentAgent,
            id: `step-${stepIndex}`,
            granularityData: {
              l1_outcome: {
                label: currentAgent.purpose,
                status: stepIndex === 0 ? 'warning' : 'success',
                warnings: stepIndex === 0 ? [
                  'The step inspected missing values in the raw dataset, but the execution output does not show that a data quality report was produced.',
                  'The step identified suspicious values in the price column, but the result does not show a follow-up validation or remediation action.'
                ] : []
              },
              l2_strategy: `Execute a robust data ingestion pipeline to prepare ${currentAgent.purpose} for downstream analysis.`,
              l3_tactics: [
                "Load Data",
                "Check Missing Values",
                "Validate Schema"
              ],
              l4_operation: [
                {
                  action: "Read dataset.csv using pandas.read_csv() with default delimiters.",
                  files: ["dataset.csv", "loader.py"]
                },
                {
                  action: "Verified DataFrame integrity: checked for nulls and data types. (see graph.png)",
                  files: ["validator.py", "graph.png"]
                },
                {
                  action: "Computed summary statistics (mean, std, quartiles) for numerical columns to identify distribution baseline.",
                  files: ["profiler.py", "stats.json"]
                },
                {
                  action: "Detected outliers using IQR method for 'price' and 'quantity' columns.",
                  files: ["outliers.py"]
                },
                {
                  action: "Sampled 5 random rows to inspect data structure and string formatting consistency.",
                  files: ["sampler.py", "preview.csv"]
                }
              ],
              l5_trace: {
                thoughts: "The dataset contains 2,847 null values in the 'region' column (approximately 3.2% of total records) which might affect downstream grouping and aggregation operations. Additionally, the 'price' column shows a right-skewed distribution with potential outliers above the 99th percentile. I will proceed by: (1) imputing missing regions using the mode value from similar product categories, (2) flagging outlier prices for manual review rather than automatic removal, and (3) converting date strings to proper datetime objects for time-series analysis compatibility.",
                code: `import pandas as pd\ndf = pd.read_csv('dataset.csv')\nprint(df.info())`,
                logs: [
                  "[INFO] Loading dataset.csv...",
                  "[WARN] 12 missing values detected in 'region'",
                  "[SUCCESS] Dataframe loaded (1000, 15)"
                ],
                io: {
                  input: { file: "dataset.csv" },
                  output: { shape: [1000, 15] }
                }
              },
              richArtifacts: stepIndex === 1 ? {
                chartType: 'bar',
                chartData: [
                  { name: 'A', value: 400 },
                  { name: 'B', value: 300 },
                  { name: 'C', value: 300 },
                ],
                summary: 'Distribution of target categories matches expected baseline.'
              } : undefined,
              decisions: [] // No logged decisions as per request
            }
          };

          setChatMessages(prev => {
            const executionMsgIndex = prev.findIndex(m => m.id === 'execution-analysis');

            const newQAPair = {
              question: `${stepIndex + 1}. ${currentAgent.purpose}`,
              answer: "",
              references: [],
              linkedStep: mockEnrichedStep
            };

            if (executionMsgIndex === -1) {
              return [...prev, {
                id: 'execution-analysis',
                content: "### Agent Execution Analysis\nConsolidated view of all analytical steps taken by the multi-agent system:",
                role: 'assistant',
                timestamp: new Date(),
                qaPairs: [newQAPair]
              }];
            } else {
              const newMsgs = [...prev];
              const existing = newMsgs[executionMsgIndex];
              let updatedPairs = [...(existing.qaPairs || [])];

              // Remove active/older version of this step
              updatedPairs = updatedPairs.filter(p => !p.linkedStep?.id.startsWith(`step-${stepIndex}`));

              // Add completed version
              updatedPairs.push(newQAPair);

              newMsgs[executionMsgIndex] = { ...existing, qaPairs: updatedPairs };
              return newMsgs;
            }
          });

          if (stepIndex === MOCK_PIPELINE.length - 1) {
            setAgentStatus('stopped')
            setIsRunning(false)
            return
          }
        }
        setSubStep(prev => prev + 1)
      }
    }, 1500)

    return () => clearInterval(interval)
  }, [isRunning, isPaused, isPlanning, stepIndex, subStep])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages])

  useEffect(() => {
    const wsUrl = 'ws://localhost:8000/ws/claude'
    const ws = new WebSocket(wsUrl)
    wsRef.current = ws

    ws.onopen = () => {
      setIsConnected(true)
      addLog(`Connected to ${viewVersion === 'v1' ? 'Claude CLI' : 'agent system'}`, 'success')
      if (userIdRef.current) {
        ws.send(JSON.stringify({ type: 'init', user_id: userIdRef.current }))
      }
    }

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data)

      if (data.type === 'v2d_start') {
        setAgentStatus('running')
        setAgentActivity('Starting DiLLS pipeline…')
        setChatMessages(prev => [...prev.filter(m => m.id !== 'v2-progress' && m.id !== data.msg_id), {
          id: data.msg_id,
          role: 'assistant' as const,
          content: '',
          timestamp: new Date(),
          v2dSteps: [],
          v2AgentEvents: [],
        }])
        return
      }

      if (
        data.type === 'v2_agent_start' ||
        data.type === 'v2_agent_message' ||
        data.type === 'v2_agent_handoff' ||
        data.type === 'v2_agent_complete' ||
        data.type === 'v2_agent_error'
      ) {
        const eventPayload: V2AgentEvent = {
          event: String(data.type).replace('v2_', '') as V2AgentEvent['event'],
          agent: data.agent,
          target: data.target,
          step: data.step,
          message: data.message || '',
          status: data.status,
          files: data.files || [],
          timestamp: data.timestamp || new Date().toISOString(),
        }
        setChatMessages(prev => prev.map(m => {
          if (m.id !== data.msg_id) return m
          return {
            ...m,
            v2AgentEvents: [...(m.v2AgentEvents || []), eventPayload],
          }
        }))
        if (eventPayload.message) {
          setAgentActivity(humanizeAgentActivity(eventPayload.message))
        }
        return
      }

      if (data.type === 'v2d_step') {
        // Phase 1 (instant): operations layer ready, activity/actions loading
        const newStep: DiLLSStep = {
          step_name: data.step_name,
          agent_name: data.agent_name,
          purpose: data.purpose,
          order: data.order,
          activity: null,
          actions: [],
          operations: (data.operations || []) as DiLLSOperation[],
          loading: true,
        }
        setChatMessages(prev => prev.map(m => {
          if (m.id !== data.msg_id) return m
          const steps = [...(m.v2dSteps || [])]
          const idx = steps.findIndex(s => s.order === data.order)
          if (idx >= 0) steps[idx] = newStep; else steps.push(newStep)
          steps.sort((a, b) => a.order - b.order)
          return { ...m, v2dSteps: steps }
        }))
        return
      }

      if (data.type === 'v2d_step_update') {
        // Phase 2 (after Gemini): all three DiLLS layers populated
        setChatMessages(prev => prev.map(m => {
          if (m.id !== data.msg_id || !m.v2dSteps) return m
          return {
            ...m,
            v2dSteps: m.v2dSteps.map(s => {
              if (s.order !== data.order) return s
              return {
                ...s,
                agent_name: data.agent_name ?? s.agent_name,
                purpose: data.purpose ?? s.purpose,
                activity: data.activity ?? null,
                actions: data.actions ?? [],
                operations: (data.operations ?? s.operations) as DiLLSOperation[],
                loading: false,
              }
            })
          }
        }))
        return
      }

      if (data.type === 'v2d_complete') {
        setChatMessages(prev => prev.filter(m => m.id !== 'v2-progress'))
        setChatMessages(prev => prev.map(m => {
          if (m.id !== data.msg_id || !m.v2dSteps || m.v2dSteps.length > 0 || m.content.trim()) return m
          return {
            ...m,
            content: 'The dashboard run finished without producing any activity steps. Please check the backend logs or try again.',
          }
        }))
        setAgentStatus('idle')
        setAgentActivity('')
        return
      }

      if (data.type === 'v2_start') {
        v2MsgIdRef.current = data.msg_id
        // Create empty tree placeholder message
        setChatMessages(prev => [...prev.filter(m => m.id !== 'v2-progress'), {
          id: data.msg_id,
          role: 'assistant' as const,
          content: '',
          timestamp: new Date(),
          v2TreeData: { agent_name: 'Agent Run', status: 'running' as const, duration_s: 0, total_tokens: 0, nodes: [] }
        }])
        return
      }

      if (data.type === 'tree_node') {
        setChatMessages(prev => prev.map(m =>
          m.id === data.msg_id && m.v2TreeData
            ? { ...m, v2TreeData: { ...m.v2TreeData, nodes: [...m.v2TreeData.nodes, data.data] } }
            : m
        ))
        return
      }

      if (data.type === 'tree_complete') {
        setChatMessages(prev => prev.map(m =>
          m.id === data.msg_id && m.v2TreeData
            ? { ...m, v2TreeData: { ...m.v2TreeData, ...data.stats } }
            : m
        ))
        setAgentStatus('idle')
        return
      }

      // --- V3 handlers ---
      if (data.type === 'v3_start') {
        setMuseUiState('idle')
        const runMode = data.run_mode || 'fresh'
        if (runMode === 'fresh') {
          setCurrentSessionId(null)
          pendingTelemetryRef.current = []
          setAgentActivity('Working on your request...')
        } else if (runMode === 'resume') {
          setAgentActivity('Resuming from saved progress...')
        } else if (runMode === 'revise') {
          setAgentActivity('Revising from the selected step...')
        } else {
          setAgentActivity('Working on your request...')
        }
        const oldReviseId = reviseMsgIdRef.current
        reviseMsgIdRef.current = null
        if (oldReviseId) {
          // Revise: remap the existing message block to the new msg_id so v3_step events land in it
          setChatMessages(prev => prev.map(m =>
            m.id === oldReviseId ? { ...m, id: data.msg_id } : m
          ))
        } else if (runMode === 'resume') {
          setChatMessages(prev => [...prev.filter(m => m.id !== 'v2-progress' && m.id !== data.msg_id), {
            id: data.msg_id,
            role: 'assistant' as const,
            content: '',
            timestamp: new Date(),
            qaPairs: []
          }])
        } else {
          // Normal start: create a new silent placeholder
          setChatMessages(prev => [...prev.filter(m => m.id !== 'v2-progress' && m.id !== data.msg_id), {
            id: data.msg_id,
            role: 'assistant' as const,
            content: '',   // empty — ChatBox skips empty strings for assistant bubbles
            timestamp: new Date(),
            qaPairs: []
          }])
        }
        return
      }

      if (data.type === 'v1_session' || data.type === 'v2_session' || data.type === 'v3_session') {
        handleIncomingSession(data.session_id || null)
        return
      }

      if (data.type === 'v3_step') {
        setFileRefreshToken(prev => prev + 1)
        const images: string[] = data.images ?? []
        const granularityData = {
          ...data.data,
          richArtifacts: mergeRichArtifacts(data.data?.richArtifacts, images)
        }
        const enrichedStep: EnrichedStep = {
          id: `v3-step-${data.order}`,
          agent: data.step_name,
          purpose: data.step_name,
          order: data.order,
          granularityData
        }
        setChatMessages(prev => prev.map(m => {
          if (m.id !== data.msg_id) return m
          const newPair = {
            question: `${data.order}. ${data.step_name}`,
            answer: '',
            references: [],
            linkedStep: enrichedStep
          }
          const qaPairs = [...(m.qaPairs || [])]
          const existingIdx = qaPairs.findIndex(pair => pair.linkedStep?.order === data.order)
          if (existingIdx >= 0) {
            qaPairs[existingIdx] = newPair
          } else {
            qaPairs.push(newPair)
          }
          qaPairs.sort((a, b) => (a.linkedStep?.order || 0) - (b.linkedStep?.order || 0))
          return { ...m, qaPairs }
        }))
        return
      }

      if (data.type === 'v3_step_update') {
        setFileRefreshToken(prev => prev + 1)
        const images: string[] = data.data?.richArtifacts?.images ?? []
        const updatedGd = {
          ...data.data,
          richArtifacts: mergeRichArtifacts(data.data?.richArtifacts, images)
        }
        setChatMessages(prev => prev.map(m => {
          if (m.id !== data.msg_id || !m.qaPairs) return m
          return {
            ...m,
            qaPairs: m.qaPairs.map(pair => {
              if (!pair.linkedStep || pair.linkedStep.order !== data.order) return pair
              return {
                ...pair,
                linkedStep: { ...pair.linkedStep, granularityData: updatedGd }
              }
            })
          }
        }))
        return
      }


      if (data.type === 'v3_complete') {
        setFileRefreshToken(prev => prev + 1)
        setChatMessages(prev => prev
          .filter(m => m.id !== 'v2-progress')
          .map(m => {
            if (!m.qaPairs) return m
            const anyStillLoading = m.qaPairs.some(p => p.linkedStep?.granularityData?.loading)
            if (!anyStillLoading) return m
            return {
              ...m,
              qaPairs: m.qaPairs.map(pair => {
                if (!pair.linkedStep?.granularityData?.loading) return pair
                return {
                  ...pair,
                  linkedStep: {
                    ...pair.linkedStep,
                    granularityData: { ...pair.linkedStep.granularityData, loading: false },
                  },
                }
              }),
            }
          })
        )
        setAgentStatus('idle')
        setAgentActivity('')
        return
      }

      if (data.type === 'qa_response') {
        const content = (data.content || '').trim()
        if (content) {
          setChatMessages(prev => [...prev, {
            id: `qa-${Date.now()}`,
            role: 'assistant' as const,
            content,
            timestamp: new Date(),
          }])
        }
        return
      }

      if (data.type === 'verify_suggestions') {
        const suggestions: string[] = Array.isArray(data.suggestions) ? data.suggestions : []
        const incomingFilePath: string = data.file_path || ''
        setChatMessages(prev => {
          // Find the most recent loading verifySuggestions placeholder
          const idx = [...prev].reverse().findIndex(
            m => m.verifySuggestions?.loading && m.verifySuggestions.filePath === incomingFilePath
          )
          if (idx < 0) return prev
          const realIdx = prev.length - 1 - idx
          const updated = [...prev]
          updated[realIdx] = {
            ...updated[realIdx],
            verifySuggestions: {
              ...updated[realIdx].verifySuggestions!,
              suggestions,
              loading: false,
            },
          }
          return updated
        })
        return
      }

      if (data.type === 'muse_response') {
        const content = (data.content || '').trim()
        const relevantFiles = Array.isArray(data.relevant_files)
          ? data.relevant_files.map((file: unknown) => String(file).trim()).filter(Boolean)
          : []
        if (/^Muse is /i.test(content)) {
          setMuseUiState('answering')
          return
        }
        if (content || relevantFiles.length > 0) {
          setChatMessages(prev => [...prev, {
            id: `muse-${Date.now()}`,
            role: 'assistant' as const,
            content,
            relevantFiles,
            timestamp: new Date(),
          }])
        }
        setMuseUiState('done')
        return
      }

      if (data.type === 'pipeline_state') {
        if (data.state === 'paused') {
          setIsPaused(true)
          setAgentStatus('idle')
          setAgentActivity('Pipeline paused. You can redefine and rerun.')
        } else if (data.state === 'cancelled') {
          setIsPaused(false)
          setAgentStatus('stopped')
          setAgentActivity('Pipeline cancelled.')
        }
        return
      }

      if (data.type === 'v2_progress') {
        // In v3/v2.1 mode: absorb into thinking bubble instead of a separate message
        if (viewVersionRef.current === 'v3' || viewVersionRef.current === 'v2.1') {
          setAgentActivity(humanizeAgentActivity(data.message))
          return
        }
        setChatMessages(prev => {
          const last = prev[prev.length - 1]
          if (last?.id === 'v2-progress') {
            return prev.map(m => m.id === 'v2-progress' ? { ...m, content: data.message } : m)
          }
          return [...prev, { id: 'v2-progress', role: 'assistant' as const, content: data.message, timestamp: new Date() }]
        })
        return
      }

      if (data.type === 'claude_output') {
        if (!data.content || data.content.trim() === '') {
          // Empty content signals the end of the process
          setAgentStatus('idle');
          return;
        }

        // In v3 mode: absorb into the thinking bubble instead of a separate message
        if (viewVersionRef.current === 'v3') {
          setAgentActivity(humanizeAgentActivity(data.content.trim()))
          return
        }

        setChatMessages(prev => {
          const lastMsg = prev[prev.length - 1];
          // If the last message is from assistant, append to it, else create a new block
          if (lastMsg && lastMsg.role === 'assistant' && !lastMsg.qaPairs) {
            const updated = [...prev];
            updated[updated.length - 1] = { ...lastMsg, content: lastMsg.content + data.content };
            return updated;
          }
          return [...prev, {
            id: Date.now().toString(),
            role: 'assistant',
            content: data.content,
            timestamp: new Date()
          }];
        });
        return;
      }

      if (data.type === 'plan_generated') {
        addLog(data.message, 'agent')
        setPipeline(data.pipeline || [])
        setAgentStatus('awaiting_approval')

        const assistantMsg: ChatMessage = {
          id: Date.now().toString(),
          content: data.message,
          role: 'assistant',
          timestamp: new Date()
        }
        setChatMessages(prev => [...prev, assistantMsg])
      } else if (data.type === 'execution_completed') {
        addLog(data.message, 'success')
        setAgentStatus('idle')

        const finalStep = pipeline[pipeline.length - 1] || MOCK_PIPELINE[pipeline.length - 1];
        const mockLinkedStep: EnrichedStep = {
          ...finalStep,
          id: `step-${pipeline.length - 1}`,
          granularityData: {
            l1_outcome: { label: finalStep.purpose, status: 'success' },
            l2_strategy: `Generated using ${finalStep.purpose} to finalize the workflow.`,
            l3_tactics: ['Final validation', 'Exporting results', 'Clean-up'],
            l4_operation: [
              { action: "Validated final output against schema.", files: ["schema.json"] },
              { action: "Exported results to output directory.", files: ["output/"] }
            ],
            l5_trace: { logs: [] },
            richArtifacts: {
              summary: "Report generated.",
              image: "https://placehold.co/600x400/indigo/white?text=Final+Report+Preview",
              imageTooltip: "Preview of Final Report PDF"
            }
          }
        };

        const assistantMsg: ChatMessage = {
          id: Date.now().toString(),
          content: data.message,
          role: 'assistant',
          timestamp: new Date(),
          qaPairs: [
            {
              question: "What is the final status of the report?",
              answer: "The final report has been generated successfully. You can review the step details below.",
              references: [],
              linkedStep: mockLinkedStep
            }
          ]
        }
        setChatMessages(prev => [...prev, assistantMsg])
      } else if (data.type === 'clarification_needed') {
        addLog(data.message, 'agent')
        setAgentStatus('idle')

        const assistantMsg: ChatMessage = {
          id: Date.now().toString(),
          content: data.message,
          role: 'assistant',
          timestamp: new Date()
        }
        setChatMessages(prev => [...prev, assistantMsg])
      } else if (data.type === 'error') {
        addLog(data.message, 'error')
        setAgentStatus('stopped')
        if (viewVersionRef.current === 'v2.1' && v2MsgIdRef.current) {
          setChatMessages(prev => prev.map(m => {
            if (m.id !== v2MsgIdRef.current) return m
            return {
              ...m,
              content: data.message || 'The dashboard run failed before producing any activity steps.',
            }
          }))
        }
      } else {
        addLog(data.message, data.type || 'info')
        if (data.message.includes('Analyzing user request') || data.message.includes('Creating execution pipeline')) {
          setAgentStatus('waiting')
        } else if (data.message.includes('Starting pipeline execution') || data.message.includes('Executing Step')) {
          setAgentStatus('executing')
        }
      }
    }

    ws.onerror = (error) => {
      setMuseUiState('idle')
      addLog('WebSocket error occurred', 'error')
      console.error('WebSocket error:', error)
    }

    ws.onclose = () => {
      setIsConnected(false)
      setMuseUiState('idle')
      addLog('Disconnected from agent system', 'error')
    }

    return () => {
      ws.close()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewVersion])

  const addLog = (message: string, type: string = 'info') => {
    console.log(`[${type}] ${message}`)
    trackSystemLog(message, type, {
      viewVersion: viewVersionRef.current,
      dataset: selectedDatasetRef.current || '(none)',
      sessionId: currentSessionIdRef.current || 'pending',
    })
  }

  const humanizeAgentActivity = (raw: string): string => {
    const text = (raw || '').trim()
    if (!text) return ''
    if (
      /^Using /i.test(text) ||
      /^Running agent/i.test(text) ||
      /^Analyzing final output/i.test(text) ||
      /^Waiting for analysis to complete/i.test(text) ||
      /^\[warn\]/i.test(text)
    ) {
      return 'Working on your request...'
    }
    if (
      /^mode=/i.test(text) ||
      /Dataset CSV:/i.test(text) ||
      /Objective report:/i.test(text) ||
      /Issue report:/i.test(text) ||
      /Working dir:/i.test(text) ||
      /\/Users\/|\.\/sandbox\//.test(text)
    ) {
      return 'Working on your request...'
    }
    if (/^Analyzing:\s*/i.test(text)) {
      return 'Preparing the next update...'
    }
    return text.length > 80 ? 'Working on your request...' : text
  }

  const detectIntent = (msg: string): 'qa' | 'pause' | 'rerun' | 'pipeline' => {
    const t = (msg || '').trim().toLowerCase()
    if (!t) return 'pipeline'
    if (/\b(pause|stop|cancel|halt)\b/.test(t)) return 'pause'
    if (/\b(rerun|restart|redo|run again|start over|resume|continue)\b/.test(t)) return 'rerun'
    const qaPatterns = /\b(what did you|what have you|what did we|explain|why did|how did|summarize|summary|what happened|what'?s the|what is the|what is this|show me|tell me about|describe|what does|what do|can you explain|could you explain|help me verify|verify whether|verify if|check whether|check if|validate whether|validate if)\b/
    if (qaPatterns.test(t) || t.endsWith('?') || t.startsWith('?')) return 'qa'
    return 'pipeline'
  }

  const detectMuseMode = (msg: string): 'qa' | 'verify' => {
    const t = (msg || '').trim().toLowerCase()
    if (/\b(help me verify|verify whether|verify if|check whether|check if|validate whether|validate if)\b/.test(t)) {
      return 'verify'
    }
    return 'qa'
  }

  const formatReviseMessage = (stepTitle: string, warnings: string[], plan: string) =>
    `Revise step "${stepTitle}"\n\nWarnings:\n${warnings.length > 0 ? warnings.join('\n') : 'No warnings captured.'}\n\nRevision plan:\n${plan}`

  const getPendingContextMessage = (
    rawMessage: string,
    verifyRef: { filePath: string; selection: string } | null,
    reviseRef: { stepTitle: string; warnings: string[] } | null,
  ) => {
    if (verifyRef) {
      return `${rawMessage}\n\n[${verifyRef.filePath}]\n${verifyRef.selection}`
    }
    if (reviseRef) {
      return formatReviseMessage(reviseRef.stepTitle, reviseRef.warnings, rawMessage)
    }
    return rawMessage
  }

  const buildUserChatMessage = (content: string): ChatMessage => ({
    id: `user-${Date.now()}`,
    content,
    role: 'user',
    timestamp: new Date(),
  })

  const sendMessage = async (
    msgOverride?: string,
    opts?: { verify?: boolean; verifyRef?: { filePath: string; selection: string } | null },
  ) => {
    const rawMessage = msgOverride || inputMessage
    // setPendingVerifyRef(null) from a caller has not been applied yet on this
    // render, so callers that already know the ref pass it in explicitly.
    const activeVerifyRef = opts && 'verifyRef' in opts ? opts.verifyRef ?? null : pendingVerifyRef
    // A verify request carries a file selection appended after the question,
    // which defeats the keyword/"ends with ?" heuristics in detectIntent.
    // Route it explicitly instead of re-deriving it from the message text.
    const isVerifyRequest = !!activeVerifyRef || !!opts?.verify
    expectNewSessionRef.current = true
    const activeReviseRef = pendingReviseRef.current
    const messageToSend = getPendingContextMessage(rawMessage, activeVerifyRef, activeReviseRef)
    setPendingVerifyRef(null)
    pendingReviseRef.current = null
    if (!messageToSend.trim()) return
    if (!userId) {
      setAgentActivity('Set User ID in Settings before sending a message')
      return
    }

    // V1 Flow: send to websocket
    if (viewVersion === 'v1') {
      if (!currentSessionIdRef.current) prepareFreshTelemetrySession()
      trackUserAction('send_message', {
        source: msgOverride ? 'programmatic' : 'chat_input',
        viewVersion,
        dataset: selectedDataset || '(none)',
        length: messageToSend.length,
      })
      const userMsg = buildUserChatMessage(messageToSend)
      setChatMessages(prev => [...prev, userMsg])
      setInputMessage('')
      setAgentStatus('waiting')
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "input",
          message: messageToSend,
          dataset: selectedDataset,
          model: selectedClaudeModelRef.current,
          user_id: userId || undefined,
          session_id: userId ? currentSessionIdRef.current ?? undefined : undefined,
        }))
      }
      return
    }

    // V2.1 Flow: chatroom-style frontend, same v2 backend pipeline
    if (viewVersion === 'v2.1') {
      prepareFreshTelemetrySession()
      trackUserAction('send_message', {
        source: msgOverride ? 'programmatic' : 'chat_input',
        viewVersion,
        dataset: selectedDataset || '(none)',
        length: messageToSend.length,
      })
      const userMsg = buildUserChatMessage(messageToSend)
      setChatMessages(prev => [...prev, userMsg])
      setInputMessage('')
      setAgentStatus('waiting')
      setAgentActivity('')
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "input",
          message: messageToSend,
          dataset: selectedDataset,
          version: "v2",
          model: selectedClaudeModelRef.current,
          user_id: userId || undefined,
          session_id: userId ? currentSessionIdRef.current ?? undefined : undefined,
        }))
      }
      return
    }

    // V3 Flow: send to websocket with version:"v3", receive v3_step events
    if (viewVersion === 'v3') {
      if (activeReviseRef) {
        if (currentSessionIdRef.current) {
          await sendPipelineControl('cancel')
        }
        setChatMessages(prev => prev.map(m => {
          if (!m.qaPairs) return m
          return {
            ...m,
            qaPairs: m.qaPairs.filter(pair => (pair.linkedStep?.order ?? 0) < activeReviseRef.stepOrder)
          }
        }))
      }

      const intent = activeReviseRef ? 'pipeline' : isVerifyRequest ? 'qa' : detectIntent(messageToSend)
      const museMode = intent === 'qa' ? (isVerifyRequest ? 'verify' : detectMuseMode(messageToSend)) : undefined
      const isActiveV3Run = (agentStatus === 'waiting' || agentStatus === 'running' || agentStatus === 'executing') && !isPaused
      const hasExistingSession = !!currentSessionIdRef.current
      const isRevise = !!activeReviseRef
      // QA intent: answer in parallel without pausing the pipeline
      if (intent !== 'qa' && isActiveV3Run && currentSessionIdRef.current) {
        trackUserAction('interrupt_pipeline_with_message', { sessionId: currentSessionIdRef.current })
        await sendPipelineControl('pause')
      }

      const isSoftRerun = intent === 'rerun'
        ? hasExistingSession
        : intent !== 'qa' && (isPaused || isActiveV3Run)
      let sidToSend = userId ? currentSessionIdRef.current : null
      if (intent !== 'qa' && !isSoftRerun && !isRevise) {
        prepareFreshTelemetrySession()
      }
      trackUserAction('send_message', {
        source: msgOverride ? 'programmatic' : 'chat_input',
        viewVersion,
        dataset: selectedDataset || '(none)',
        length: messageToSend.length,
      })
      if (userId && isSoftRerun) {
        trackUserAction('rerun_pipeline', { mode: 'soft', sessionId: sidToSend || 'unknown' })
      } else if (intent !== 'qa' && !isRevise) {
        sidToSend = null
      }
      expectNewSessionRef.current = sidToSend === null
      const userMsg = buildUserChatMessage(messageToSend)
      setChatMessages(prev => [...prev, userMsg])
      setInputMessage('')
      setMuseUiState(intent === 'qa' ? 'answering' : 'idle')
      if (intent !== 'qa') {
        setAgentStatus('waiting')
        setAgentActivity(activeReviseRef ? 'Revising from the selected step...' : isSoftRerun ? 'Applying your update and rerunning impacted stages...' : '')
        setIsPaused(false)
      }
      if (activeReviseRef) {
        reviseMsgIdRef.current = activeReviseRef.targetMsgId
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "input",
          message: activeReviseRef ? rawMessage : messageToSend,
          dataset: selectedDataset,
          version: "v3",
          intent: intent,
          redefine: activeReviseRef ? false : isSoftRerun,
          revise: !!activeReviseRef,
          revise_from_step: activeReviseRef?.stepTitle,
          revise_from_order: activeReviseRef?.stepOrder,
          revise_warnings: activeReviseRef ? activeReviseRef.warnings.join('; ') : undefined,
          rerun_mode: isSoftRerun ? "soft" : "normal",
          muse_mode: museMode,
          model: selectedClaudeModelRef.current,
          user_id: userId || undefined,
          session_id: sidToSend ?? undefined,
        }))
      }
      return
    }

    // Demo Conversation Flow (Bypass WS for demo)
    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      content: messageToSend,
      role: 'user',
      timestamp: new Date()
    }

    setChatMessages(prev => {
      // Check if this message corresponds to a suggested action in the last message
      const lastMsg = prev[prev.length - 1];
      if (lastMsg && lastMsg.suggestedActions?.includes(messageToSend)) {
        // Update the previous message to mark this action as selected
        const updatedPrev = [...prev];
        updatedPrev[updatedPrev.length - 1] = {
          ...lastMsg,
          selectedAction: messageToSend
        };
        return [...updatedPrev, userMsg];
      }
      return [...prev, userMsg];
    })
    setInputMessage('')
    setAgentStatus('waiting')

    // Stage 0: First user message → Answer + Suggestions
    if (demoStep === 0) {
      setTimeout(() => {
        const assistantMsg: ChatMessage = {
          id: Date.now().toString(),
          content: "I've analyzed the data source step. The dataset shows high skew in the 'price' column and 2,847 missing values in 'region'. Based on this analysis, here are my recommendations for how to proceed.",
          role: 'assistant',
          timestamp: new Date(),
          suggestedActions: [
            'Apply outlier filtering',
            'Generate data quality report',
            'Others'
          ]
        }
        setChatMessages(prev => [...prev, assistantMsg])
        setAgentStatus('idle')
        setDemoStep(1)
      }, 1200)
      return
    }

    // Stage 1: User picks suggestion → Ask Execution Preference
    if (demoStep === 1) {
      setTimeout(() => {
        const assistantMsg: ChatMessage = {
          id: Date.now().toString(),
          content: "I've prepared the environment and scripts. How would you like to run the training process?",
          role: 'assistant',
          timestamp: new Date(),
          clarificationQuestions: {
            question: "Choose an execution method:",
            options: [
              'Use run.sh script (Easiest)',
              'Run manual steps explicitly'
            ]
          }
        }
        setChatMessages(prev => [...prev, assistantMsg])
        setAgentStatus('idle')
        setDemoStep(2)
      }, 1200)
      return
    }

    // Stage 2 is now handled in handleQuestionAnswer directly
  }

  const handleUploadSuccess = (newFiles: File[]) => {
    setUploadedFiles(prev => [...prev, ...newFiles])
    setIsUploadModalOpen(false)
    addLog(`Uploaded ${newFiles.length} file(s)`, 'success')
  }

  const handleRemoveFile = (index: number) => {
    setUploadedFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handleBadgeClick = (stepName: string) => {
    console.log("Badge clicked:", stepName)
  }

  const handleReferenceClick = (stepIdx: number) => {
    console.log("Reference clicked index:", stepIdx)
  }

  const handleRevise = (stepId: string, stepOrder: number) => {
    // Collect warnings, suggestions, and the source message block containing this step.
    let stepWarnings: string[] = []
    let stepSuggestions: string[] = []
    let targetMsgId: string | null = null
    let stepTitle = stepId.replace(/^step-\d+-?/, '').replace(/-/g, ' ') || `Step ${stepOrder}`
    for (const m of chatMessages) {
      if (!m.qaPairs) continue
      for (const pair of m.qaPairs) {
        if (pair.linkedStep?.order === stepOrder) {
          stepWarnings = pair.linkedStep.granularityData.l1_outcome.warnings || []
          stepSuggestions = pair.linkedStep.granularityData.l1_outcome.revision_suggestions || []
          stepTitle = pair.linkedStep.granularityData?.l1_outcome?.label || pair.linkedStep.purpose || stepTitle
          targetMsgId = m.id
          break
        }
      }
      if (targetMsgId) break
    }

    pendingReviseRef.current = {
      stepTitle,
      stepOrder,
      warnings: stepWarnings,
      targetMsgId,
    }

    const suggestedActions = stepSuggestions.length > 0
      ? [...stepSuggestions, ...(stepSuggestions.includes('Others') ? [] : ['Others'])]
      : ['Describe the fix you want in chat', 'Others']

    setChatMessages(prev => [...prev, {
      id: `assistant-revise-${Date.now()}`,
      role: 'assistant',
      content: `How would you like me to revise "${stepTitle}"?`,
      timestamp: new Date(),
      suggestedActions,
    }])
    setMuseUiState('done')
  }

  const handlePauseToggle = async () => {
    if (viewVersion !== 'v3') return
    if (isPaused) {
      // Resume flag only affects UI; actual run resumes on next user message (soft rerun).
      setIsPaused(false)
      setAgentActivity('')
      return
    }
    if (!currentSessionIdRef.current) return
    trackUserAction('pause_pipeline', { sessionId: currentSessionIdRef.current })
    const ok = await sendPipelineControl('pause')
    if (ok) {
      setAgentActivity('Pausing pipeline...')
    }
  }

  const handleAskAboutWarning = (stepId: string, warnings: string[]) => {
    let stepLabel = 'Unknown Step'
    let stepPurpose = 'this step'
    for (const m of chatMessages) {
      if (!m.qaPairs) continue
      for (const pair of m.qaPairs) {
        if (pair.linkedStep?.id === stepId) {
          stepLabel = pair.linkedStep.granularityData?.l1_outcome?.label || pair.linkedStep.purpose || stepLabel
          stepPurpose = pair.linkedStep.purpose || stepPurpose
          break
        }
      }
    }
    const message = `Explain why there are warnings in "${stepPurpose}": ${warnings.join(', ')}`
    setChatMessages(prev => [...prev, {
      id: `user-${Date.now()}`,
      role: 'user',
      content: message,
      timestamp: new Date(),
    }])
    setMuseUiState('answering')
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "input",
        message,
        dataset: selectedDataset,
        version: "v3",
        intent: "qa",
        muse_mode: "warning_explain",
        step_name: stepLabel,
        step_warnings: warnings,
        model: selectedClaudeModelRef.current,
        user_id: userId || undefined,
        session_id: currentSessionIdRef.current || undefined,
      }))
    }
  }

  return (
    <div className="min-h-screen bg-white text-gray-900 overflow-hidden font-sans flex">
      {/* 1. Activity Bar (Always Visible) */}
      <div className="w-[60px] bg-gray-50 border-r border-gray-200 flex flex-col items-center py-6 gap-6 z-30 flex-shrink-0">
        {/* Logo / Brand */}
        <div className="w-8 h-8 bg-gray-900 rounded-lg flex items-center justify-center text-white mb-2 shadow-lg shadow-indigo-500/20 ring-1 ring-black/5">
          <Command size={18} />
        </div>

        {/* Navigation Icons */}

        <button
          onClick={() => {
            const newState = !isSidebarOpen;
            setIsSidebarOpen(newState);
            if (newState) setIsSettingsOpen(false);
          }}
          className={`p-2 rounded-lg transition-colors ${isSidebarOpen ? 'text-indigo-600 bg-white shadow-sm ring-1 ring-gray-200' : 'text-gray-400 hover:text-gray-900 hover:bg-white'}`}
          title="Files"
        >
          <Files size={20} />
        </button>

        <button
          onClick={runDemo}
          className="p-2 text-gray-400 hover:text-indigo-600 hover:bg-white rounded-lg transition-colors"
          title="Run Demo"
        >
          <Play size={20} />
        </button>

        <button
          onClick={() => {
            const newState = !isSettingsOpen;
            setIsSettingsOpen(newState);
            if (newState) setIsSidebarOpen(false);
          }}
          className={`p-2 rounded-lg transition-colors ${isSettingsOpen ? 'text-indigo-600 bg-white shadow-sm ring-1 ring-gray-200' : 'text-gray-400 hover:text-gray-900 hover:bg-white'}`}
          title="Settings"
        >
          <Settings size={20} />
        </button>

        <div className="flex-1"></div>
      </div>

      {/* 2. Main Layout Container (Sidebar + Content) */}
      <div className="flex-1 flex flex-col h-screen relative min-w-0">

        {/* Content Area */}
        <div className="flex-1 flex overflow-hidden relative bg-gray-50/30">

          {/* Collapsible File System Sidebar */}
          <div
            className={`
            relative flex-shrink-0 border-r border-gray-200 bg-white overflow-hidden
            ${isSidebarResizing ? '' : 'transition-all duration-300 ease-in-out'}
            ${isSidebarOpen ? 'opacity-100' : 'opacity-0 border-none'}
          `}
            style={{
              width: isSidebarOpen ? `${sidebarWidth}px` : '0px',
              maxWidth: '72vw',
            }}
          >
            <div className="h-full w-full min-w-0 p-2">
              <ProjectFileSystem
                files={uploadedFiles}
                userId={userId}
                sessionId={currentSessionId}
                datasetName={selectedDataset}
                openFilePath={requestedEditorFile}
                openFileNonce={requestedEditorFileNonce}
                refreshToken={fileRefreshToken}
                onPrefillAction={(prompt) => setInputMessage(prompt)}
                onPrefillWithRef={(_prompt, filePath, selection) => {
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    const placeholderId = `muse-verify-ask-${Date.now()}`
                    setPendingVerifyRef({ filePath, selection })
                    setChatMessages(prev => [...prev, {
                      id: placeholderId,
                      content: '',
                      role: 'assistant' as const,
                      timestamp: new Date(),
                      verifySuggestions: { filePath, selection, suggestions: [], loading: true },
                    }])
                    wsRef.current.send(JSON.stringify({
                      type: 'verify_suggestions_request',
                      session_id: currentSessionId,
                      file_path: filePath,
                      selection,
                    }))
                  } else {
                    // Fallback: WS not open, use static message
                    setInputMessage(_prompt)
                    setPendingVerifyRef({ filePath, selection })
                    setChatMessages(prev => [...prev, {
                      id: `muse-verify-ask-${Date.now()}`,
                      content: "What would you like me to verify? Type your question in the input below, starting with \"Help me verify...\"",
                      role: 'assistant' as const,
                      timestamp: new Date(),
                    }])
                  }
                }}
              />
            </div>
            {isSidebarOpen && (
              <div
                className="absolute top-0 right-0 h-full w-2 cursor-col-resize bg-transparent hover:bg-indigo-100/80"
                onMouseDown={() => setIsSidebarResizing(true)}
                title="Drag to resize sidebar"
              />
            )}
          </div>

          <div className="flex-1 flex flex-col min-w-0 transition-all duration-300 relative">

            <div className={`flex-1 flex flex-col overflow-hidden w-full transition-all duration-500 ${chatMessages.length === 0 ? 'justify-center items-center' : 'p-4'}`}>
              <div className="w-full max-w-5xl mx-auto h-full flex flex-col relative pt-20 transition-all duration-500">
                <ChatBox
                  messages={chatMessages}
                  inputMessage={inputMessage}
                  setInputMessage={setInputMessage}
                  sendMessage={sendMessage}
                  isConnected={isConnected}
                  isWaiting={museUiState !== 'idle' || agentStatus === 'waiting' || agentStatus === 'running' || agentStatus === 'executing'}
                  agentActivity={
                    museUiState === 'answering'
                      ? 'Answering...'
                      : museUiState === 'done'
                        ? 'Answer ready'
                        : agentActivity
                  }
                  globalLevel={globalLevel}
                  chatEndRef={chatEndRef}
                  uploadedFiles={uploadedFiles}
                  onRemoveFile={handleRemoveFile}
                  onBadgeClick={handleBadgeClick}
                  onReferenceClick={handleReferenceClick}
                  onPlusClick={() => {
                    trackUserAction('open_upload_modal', {})
                    setIsUploadModalOpen(true)
                  }}
                  onAskAboutWarning={(stepId, warnings) => {
                    handleAskAboutWarning(stepId, warnings)
                  }}
                  onRevise={handleRevise}
                  onFileClick={(filePath: string) => {
                    setIsSidebarOpen(true)
                    setRequestedEditorFile(filePath)
                    setRequestedEditorFileNonce(prev => prev + 1)
                    trackUserAction('open_step_file_in_editor', { filePath, sessionId: currentSessionId || 'unknown' })
                  }}
                  showPlan={showPlan}
                  showCoT={showCoT}
                  showCode={showCode}
                  showLogs={showLogs}
                  isPaused={viewVersion === 'v3' ? isPaused : false}
                  onPauseToggle={viewVersion === 'v3' ? handlePauseToggle : undefined}
                  onQuestionAnswer={handleQuestionAnswer}
                  viewVersion={viewVersion}
                  hasUserId={!!userId}
                  onVerifySuggestionSelect={(suggestion, filePath, selection) => {
                    setPendingVerifyRef(null)
                    void sendMessage(suggestion, { verify: true, verifyRef: { filePath, selection } })
                  }}
                  onVerifySuggestionTypeOwn={(filePath, selection) => {
                    setPendingVerifyRef({ filePath, selection })
                    setInputMessage('')
                  }}
                />
              </div>
            </div>
          </div>

          {/* Left Settings Panel */}
          <div className={`
            absolute left-0 top-0 bottom-0 z-40 bg-white/80 backdrop-blur-xl border-r border-white/20 shadow-2xl transition-all duration-300 ease-in-out overflow-hidden
            ${isSettingsOpen ? 'w-[280px] opacity-100 translate-x-0' : 'w-0 opacity-0 -translate-x-4 border-none'}
          `}>
            <div className="h-full w-[280px] p-6 flex flex-col">
              <div className="flex items-center justify-between mb-8">
                <h3 className="text-sm font-bold text-gray-800 uppercase tracking-widest flex items-center gap-2">
                  <Settings size={14} /> Display
                </h3>
                <button onClick={() => setIsSettingsOpen(false)} className="text-gray-400 hover:text-gray-600 transition-colors">
                  <div className="w-1 h-8 rounded-full bg-gray-200" />
                </button>
              </div>

              <div className="space-y-8">
                {/* Visibility Toggles */}
                <div className="space-y-4">
                  <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-2">Sections</h3>

                  {/* User ID */}
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">User ID</label>
                    <input
                      type="text"
                      value={userId}
                      onChange={(e) => setUserId(e.target.value.trim())}
                      placeholder="Enter user ID (required for session)"
                      className="w-full text-sm px-3 py-2 rounded border border-gray-200 bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                    />
                  </div>

                  {/* Dataset Selection */}
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Target Dataset</label>
                    <CustomSelect
                      value={selectedDataset}
                      onChange={(v) => {
                        trackUserAction('select_dataset', { value: v })
                        setSelectedDataset(v)
                      }}
                      options={[
                        { value: '', label: '(None)' },
                        ...[...datasets].sort((a, b) => a.localeCompare(b)).map(d => ({ value: d, label: d }))
                      ]}
                    />
                  </div>

                  {/* Session ID (only when User ID is set) */}
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Session ID</label>
                    <div className="text-xs font-mono text-gray-600 truncate px-2 py-1.5 rounded border border-gray-200 bg-gray-50">
                      {userId ? (currentSessionId || '—') : 'Set User ID first'}
                    </div>
                  </div>

                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Connection</label>
                    <div className="flex items-center gap-2 rounded border border-gray-200 bg-gray-50 px-3 py-2">
                      <span className={`h-2.5 w-2.5 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`} />
                      <span className="text-sm font-medium text-gray-700">
                        {isConnected ? 'Connected' : 'Disconnected'}
                      </span>
                    </div>
                  </div>

                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Claude Model</label>
                    <CustomSelect
                      value={selectedClaudeModel}
                      onChange={(value) => {
                        const next = value as ClaudeModelChoice
                        trackUserAction('select_claude_model', { model: next })
                        setSelectedClaudeModel(next)
                      }}
                      options={CLAUDE_MODEL_OPTIONS}
                    />
                  </div>

                  {userId && (
                    <div className="mb-4">
                      <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">Saved Sessions</label>
                      <CustomSelect
                        value={selectedSavedSessionId}
                        onChange={(sessionId) => {
                          trackUserAction('select_saved_session', { sessionId })
                          void hydrateSession(sessionId)
                        }}
                        options={[
                          { value: '', label: savedSessions.length > 0 ? 'Choose a session directory...' : 'No saved sessions yet' },
                          ...savedSessions.map((session) => ({
                            value: session.session_id,
                            label: formatSessionOptionLabel(session),
                          })),
                        ]}
                      />
                    </div>
                  )}

                  {/* Version Selection */}
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1 uppercase tracking-wider">View Version</label>
                    <CustomSelect
                      value={viewVersion}
                      onChange={(v) => {
                        const vv = v as 'v1' | 'v2.1' | 'v3';
                        trackUserAction('select_view_version', { value: vv })
                        setViewVersion(vv);
                        viewVersionRef.current = vv;
                      }}
                      options={[
                        { value: 'v1', label: 'Version 1' },
                        { value: 'v2.1', label: 'Version 2.1 (Chat)' },
                        { value: 'v3', label: 'Version 3' },
                      ]}
                    />
                  </div>

                  {/* Show Plan Toggle REMOVED */}

                  {viewVersion === 'v3' && (
                    <>
                      <label className="flex items-center justify-between p-3 rounded-xl bg-white/50 border border-white/50 shadow-sm cursor-pointer hover:bg-white hover:shadow-md transition-all group">
                        <span className="font-medium text-sm text-gray-600 group-hover:text-gray-900 transition-colors">Show Thoughts</span>
                        <div className={`w-9 h-5 rounded-full p-0.5 duration-300 transition-colors ${showCoT ? 'bg-indigo-500' : 'bg-gray-200'}`}>
                          <div className={`w-4 h-4 rounded-full bg-white shadow-sm duration-300 transform ${showCoT ? 'translate-x-4' : ''}`} />
                        </div>
                        <input type="checkbox" checked={showCoT} onChange={(e) => { trackUserAction('toggle_setting', { key: 'showCoT', value: e.target.checked }); setShowCoT(e.target.checked) }} className="hidden" />
                      </label>

                      <label className="flex items-center justify-between p-3 rounded-xl bg-white/50 border border-white/50 shadow-sm cursor-pointer hover:bg-white hover:shadow-md transition-all group">
                        <span className="font-medium text-sm text-gray-600 group-hover:text-gray-900 transition-colors">Show Code</span>
                        <div className={`w-9 h-5 rounded-full p-0.5 duration-300 transition-colors ${showCode ? 'bg-indigo-500' : 'bg-gray-200'}`}>
                          <div className={`w-4 h-4 rounded-full bg-white shadow-sm duration-300 transform ${showCode ? 'translate-x-4' : ''}`} />
                        </div>
                        <input type="checkbox" checked={showCode} onChange={(e) => { trackUserAction('toggle_setting', { key: 'showCode', value: e.target.checked }); setShowCode(e.target.checked) }} className="hidden" />
                      </label>

                      <label className="flex items-center justify-between p-3 rounded-xl bg-white/50 border border-white/50 shadow-sm cursor-pointer hover:bg-white hover:shadow-md transition-all group">
                        <span className="font-medium text-sm text-gray-600 group-hover:text-gray-900 transition-colors">Show System Logs</span>
                        <div className={`w-9 h-5 rounded-full p-0.5 duration-300 transition-colors ${showLogs ? 'bg-indigo-500' : 'bg-gray-200'}`}>
                          <div className={`w-4 h-4 rounded-full bg-white shadow-sm duration-300 transform ${showLogs ? 'translate-x-4' : ''}`} />
                        </div>
                        <input type="checkbox" checked={showLogs} onChange={(e) => { trackUserAction('toggle_setting', { key: 'showLogs', value: e.target.checked }); setShowLogs(e.target.checked) }} className="hidden" />
                      </label>
                    </>
                  )}

                  {/* User Action Instrumentation Viewer */}
                  <div className="pt-2">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">User Action Logs</span>
                      <button
                        onClick={() => {
                          trackUserAction('toggle_user_action_panel', { open: !showUserActionPanel })
                          setShowUserActionPanel(v => !v)
                        }}
                        className="text-[10px] px-2 py-1 rounded border border-gray-200 bg-white hover:bg-gray-50 text-gray-600"
                      >
                        {showUserActionPanel ? 'Hide' : 'Open'}
                      </button>
                    </div>
                    {showUserActionPanel && (
                      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
                        <div className="px-3 py-2 border-b border-gray-100">
                          <div className="text-[11px] text-gray-500 leading-relaxed">
                            <div>Live: {userActionEvents.length} events</div>
                            <div>Persisted: {persistedUserActionEvents.length} events {currentSessionId ? `(session: ${currentSessionId.slice(0, 8)}...)` : '(session pending)'}</div>
                            {persistedUserActionEvents.length === 0 && userActionEvents.length > 0 && (
                              <div className="text-amber-600">Showing live buffer until persisted events arrive.</div>
                            )}
                            {telemetryError && (
                              <div className="text-red-600">{telemetryError}</div>
                            )}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => {
                                trackUserAction('refresh_user_action_logs', { sessionId: currentSessionId || 'unknown' })
                                refreshPersistedUserActions()
                              }}
                              className="text-[10px] px-2 py-1 rounded border border-gray-200 text-gray-600 bg-gray-50 hover:bg-gray-100"
                            >
                              Refresh
                            </button>
                            <button
                              onClick={async () => {
                                trackUserAction('reset_user_action_logs', { previousCount: userActionEvents.length, sessionId: currentSessionId || 'unknown' })
                                setUserActionEvents([])
                                setPersistedUserActionEvents([])
                                if (currentSessionId) {
                                  const delUrl = userId
                                    ? `http://localhost:8000/api/user-actions/${encodeURIComponent(currentSessionId)}?user_id=${encodeURIComponent(userId)}`
                                    : `http://localhost:8000/api/user-actions/${encodeURIComponent(currentSessionId)}`
                                  await fetch(delUrl, { method: 'DELETE' }).catch(() => undefined)
                                }
                              }}
                              className="text-[10px] px-2 py-1 rounded border border-red-200 text-red-600 bg-red-50 hover:bg-red-100"
                            >
                              Reset
                            </button>
                            <button
                              onClick={() => {
                                trackUserAction('download_user_action_logs', { count: getVisibleUserActionEvents().length, sessionId: currentSessionId || 'unknown' })
                                downloadUserActionLogs()
                              }}
                              disabled={getVisibleUserActionEvents().length === 0}
                              className="text-[10px] px-2 py-1 rounded border border-gray-200 text-gray-600 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Download
                            </button>
                          </div>
                        </div>
                        <div className="max-h-56 overflow-y-auto p-2 space-y-1">
                          {((persistedUserActionEvents.length > 0 ? persistedUserActionEvents : userActionEvents).length === 0) ? (
                            <div className="text-[11px] text-gray-400 px-1 py-2">No events yet.</div>
                          ) : (
                            [...(persistedUserActionEvents.length > 0 ? persistedUserActionEvents : userActionEvents)].reverse().map((evt, i) => (
                              <div key={`${evt.ts}-${i}`} className="text-[10px] border border-gray-100 rounded p-2 bg-gray-50">
                                <div className="font-mono text-gray-500">{new Date(evt.ts).toLocaleTimeString()}</div>
                                <div className="font-bold text-gray-700">{evt.action}</div>
                                <pre className="mt-1 text-[10px] text-gray-500 whitespace-pre-wrap break-all">{JSON.stringify(evt.payload)}</pre>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Fake UI Settings Trigger */}
                  <div className="pt-6 mt-6 border-t border-gray-100">
                    <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-4">Design Resources</h3>
                    <button
                      onClick={() => {
                        setIsSettingsOpen(false);
                        setIsFakeUiModalOpen(true);
                      }}
                      className="w-full py-2 bg-white border border-gray-200 hover:border-indigo-300 hover:text-indigo-600 text-gray-600 rounded-lg text-sm font-bold transition-all items-center justify-center flex gap-2"
                    >
                      Open Fake UI Mockups
                    </button>
                  </div>

                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        title="UPLOAD DATA FILES"
      >
        <FileUpload onUploadSuccess={handleUploadSuccess} />
      </Modal>

      <Modal
        isOpen={isFakeUiModalOpen}
        onClose={() => setIsFakeUiModalOpen(false)}
        title="FAKE UI MOCKUPS"
        maxWidthClass="max-w-[96vw]"
      >
        <div className="bg-white -m-6 p-6 flex flex-col gap-6">
          {/* Dropdown to select mockup */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-sm font-bold text-gray-600">Select UI:</span>
            <CustomSelect
              value={fakeUiMockup}
              onChange={setFakeUiMockup}
              options={[
                { value: '1', label: 'Contextual Specification' },
                { value: '2', label: 'Issues Detected Tooltip' },
                { value: '3', label: 'Granular Trace Step (L1–L5)' },
                { value: '4', label: 'Explanation + Actionable Options' },
                { value: '5', label: 'L5 Linear Trace (Codes + Commands)' },
                { value: '6', label: 'Uploaded Image Browser Frame' },
                { value: '7', label: 'Behavior Interaction Timeline' },
                { value: '8', label: 'Verify Chat Prompt' },
                { value: '9', label: 'Revise Chat Prompt' },
                { value: '10', label: 'Warning Ask Reply' },
                { value: '11', label: 'Plain Chat Reply' },
                { value: '12', label: 'Verify Context Menu' },
              ]}
              className="w-[280px]"
            />
            <button
              type="button"
              onClick={() => {
                trackUserAction('open_upload_modal_from_fake_ui', { mockup: fakeUiMockup })
                setIsUploadModalOpen(true)
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
            >
              <ImageIcon size={16} />
              Upload Image
            </button>
          </div>

          <div className="flex justify-center max-h-[70vh] overflow-y-auto w-full">
          <div className="flex flex-col gap-10 w-full shrink-0 items-center">
            {/* Mockup 1: Contextual Specification */}
            {fakeUiMockup === '1' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[480px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup1">
              <div className="flex items-center justify-between mb-2">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Contextual Specification</div>
                <button
                  onClick={() => handleDownloadImage(mockup1Ref, 'mockup_contextual')}
                  className="opacity-0 group-hover/mockup1:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div ref={mockup1Ref} className="p-[2px]">
                <div className="border-2 border-indigo-300 rounded-2xl bg-white overflow-hidden flex flex-col shadow-none">
                  <div className="p-3 pb-2 w-full">
                    <div
                      className="bg-indigo-50/80 border-2 border-indigo-200/80 rounded-[10px] p-4 text-[16px] text-[#1e2150] leading-[1.6] font-bold outline-none"
                      contentEditable
                      suppressContentEditableWarning
                      spellCheck="false" autoCorrect="off" autoCapitalize="off"
                    >
                      <span className="font-black uppercase tracking-widest text-[12px] text-[#7178a3] mr-4" contentEditable suppressContentEditableWarning spellCheck="false" autoCorrect="off" autoCapitalize="off">SUMMARY</span>
                      Trained a <span className="text-[#1e2150] border-b-[3px] border-dotted border-[#ff4e4e] pb-[1px]" contentEditable suppressContentEditableWarning spellCheck="false" autoCorrect="off" autoCapitalize="off">Random Forest</span> classifier
                    </div>
                  </div>
                  <div className="px-3 pb-3 flex items-start gap-3 mt-1">
                    <div
                      className="w-[56px] h-[58px] rounded-[18px] bg-[#3eb67a] flex items-center justify-center flex-shrink-0 text-white font-black text-[14px] tracking-widest outline-none"
                      contentEditable suppressContentEditableWarning spellCheck="false" autoCorrect="off" autoCapitalize="off"
                    >
                      USER
                    </div>
                    <div className="flex-1 bg-white rounded-[14px] px-4 py-3 text-[16px] text-[#1e2150] font-semibold leading-relaxed relative border-2 border-gray-300 transition-all group flex items-start min-h-[58px]">
                      <span className="outline-none w-full" contentEditable suppressContentEditableWarning spellCheck="false" autoCorrect="off" autoCapitalize="off">
                        Why did you choose <span className="border-b-[2.5px] border-wavy border-[#ff4e4e] pb-[2px]" contentEditable suppressContentEditableWarning spellCheck="false" autoCorrect="off" autoCapitalize="off">this model</span>?
                      </span>

                      <div className="absolute right-2 flex items-center gap-1.5 opacity-100 transition-opacity top-1/2 -translate-y-1/2">
                        <button className="p-1.5 rounded-full hover:bg-gray-200 text-gray-500 hover:text-gray-800 transition-colors bg-gray-100 border border-gray-200">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>
                        </button>
                        <button className="p-1.5 rounded-full hover:bg-gray-800 text-white transition-colors bg-black flex items-center justify-center border border-black">
                          <Send size={13} className="fill-white translate-x-[-1px] translate-y-[1px]" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '2' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[360px] min-w-[250px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup2">
              <div className="flex items-center justify-between mb-2">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Issues Detected Warning Tooltip</div>
                <button
                  onClick={() => handleDownloadImage(mockup2Ref, 'mockup_issues')}
                  className="opacity-0 group-hover/mockup2:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div className="relative mx-auto w-full">
                <div ref={mockup2Ref} className="p-[2px]">
                  <div className="w-full bg-white text-gray-800 text-[14px] rounded-xl border-2 border-gray-300 overflow-hidden p-4 relative shadow-none">
                    <div className="font-black text-amber-600 mb-3 flex items-center justify-between text-[15px]">
                      <div className="flex items-center gap-1.5"><AlertTriangle size={16} strokeWidth={2.5} /> Issues Detected</div>
                      <div className="bg-amber-100/80 text-amber-800 px-2 py-0.5 rounded-md text-[11px] border-[1.5px] border-amber-300 font-bold">1 issue</div>
                    </div>

                    <ul className="ml-0 space-y-3 mb-5 text-gray-700 font-semibold pr-2 pb-1 break-words text-left whitespace-normal leading-relaxed text-[15px]">
                      <li className="flex items-start gap-2">
                        <AlertTriangle size={16} strokeWidth={2.5} className="text-amber-500 mt-0.5 shrink-0" />
                        <span
                          className="leading-relaxed outline-none"
                          contentEditable suppressContentEditableWarning spellCheck="false" autoCorrect="off" autoCapitalize="off"
                        >
                          The step reports a possible class imbalance, but the execution result does not show a follow-up validation or mitigation step.
                        </span>
                      </li>
                    </ul>

                    <div className="flex flex-col gap-2.5">
                      <div className="flex flex-col gap-2">
                        <button className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-black transition-colors flex items-center justify-center text-[13px] border-[1.5px] border-slate-200">
                          Ask
                        </button>
                        <button className="w-full py-2 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-md font-black transition-colors flex items-center justify-center text-[13px] border-[1.5px] border-amber-300 border-opacity-60">
                          Revise
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '4' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[420px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup4">
              <div className="flex items-center justify-between mb-2">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Explanation + Actionable Next Steps</div>
                <button
                  onClick={() => handleDownloadImage(mockup4Ref, 'mockup_explanation_actionable')}
                  className="opacity-0 group-hover/mockup4:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div ref={mockup4Ref} className="p-[2px] space-y-4">
                {/* Variant 1: Explanation + Suggested Next Steps */}
                <div className="flex gap-3 items-start flex-row">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-green-600 text-white">
                    <span className="text-xs font-bold">LLM</span>
                  </div>
                  <div className="flex flex-col w-full min-w-0">
                    <div className="rounded-lg px-4 py-3 bg-white text-gray-900 border-2 border-gray-300">
                      <p className="text-[15px] text-gray-700 leading-relaxed mb-0 font-semibold">
                        The step flagged suspicious data quality signals, but the execution result does not show a corresponding report or follow-up validation. Here are my recommendations.
                      </p>
                      <div className="mt-4 pt-3 border-t-2 border-gray-200">
                        <div className="text-[12px] font-bold text-gray-400 uppercase tracking-widest mb-2">
                          Suggested Next Steps
                        </div>
                        <div className="flex flex-col gap-2">
                          <button className="w-full text-left px-3 py-2 rounded-lg text-[14px] bg-gray-200 text-gray-900 font-bold border border-gray-300 transition-all flex justify-between items-center">
                            <span>Apply outlier filtering</span>
                            <span>✓</span>
                          </button>
                          <button className="w-full text-left px-3 py-2 rounded-lg text-[14px] bg-gray-50 border border-gray-100 text-gray-400 opacity-60 transition-all flex justify-between items-center cursor-not-allowed">
                            <span>Generate data quality report</span>
                          </button>
                          <button className="w-full text-left px-3 py-2 rounded-lg text-[14px] bg-gray-50 border border-gray-100 text-gray-400 opacity-60 transition-all flex justify-between items-center cursor-not-allowed">
                            <span>Others</span>
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="text-xs mt-1 text-left text-gray-500">2:34 PM</div>
                  </div>
                </div>
                {/* Variant 2: Explanation + Clarification Questions */}
                <div className="flex gap-3 items-start flex-row">
                  <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-green-600 text-white">
                    <span className="text-xs font-bold">LLM</span>
                  </div>
                  <div className="flex flex-col w-full min-w-0">
                    <div className="rounded-lg px-4 py-3 bg-white text-gray-900 border-2 border-gray-300">
                      <p className="text-[15px] text-gray-700 leading-relaxed mb-0 font-semibold">
                        How would you like to run the training?
                      </p>
                      <div className="mt-4 pt-3 border-t-2 border-gray-200">
                        <div className="text-[12px] font-bold text-gray-400 uppercase tracking-widest mb-2">
                          Suggested Next Steps
                        </div>
                        <div className="flex flex-col gap-2">
                          <button className="w-full text-left px-3 py-2 rounded-lg text-[14px] bg-gray-200 text-gray-900 font-bold border border-gray-300 transition-all flex justify-between items-center">
                            <span>Use GPU (recommended)</span>
                            <span>✓</span>
                          </button>
                          <button className="w-full text-left px-3 py-2 rounded-lg text-[14px] bg-gray-50 border border-gray-100 text-gray-400 opacity-60 transition-all flex justify-between items-center cursor-not-allowed">
                            <span>Use CPU only</span>
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="text-xs mt-1 text-left text-gray-500">2:35 PM</div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '3' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[520px] min-w-[320px] max-w-full h-[560px] min-h-[360px] resize overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup3">
              <div className="flex items-center justify-between mb-2 gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600">
                  <input
                    type="checkbox"
                    checked={fakeUiAnnotateWarning}
                    onChange={(e) => setFakeUiAnnotateWarning(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500"
                  />
                  Annotate warning
                </label>
                <button
                  onClick={() => handleDownloadImage(mockup3Ref, 'mockup_trace')}
                  className="opacity-0 group-hover/mockup3:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div className="grid gap-3 mb-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Step title</span>
                  <input
                    type="text"
                    value={fakeUiStepTitle}
                    onChange={(e) => setFakeUiStepTitle(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-800 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    placeholder="Enter step title"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Warnings</span>
                  <textarea
                    value={fakeUiWarningDraft}
                    onChange={(e) => setFakeUiWarningDraft(e.target.value)}
                    className="min-h-[76px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
                    placeholder="One warning per line"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                    <span>Warning distance</span>
                    <span>{fakeUiWarningOffset}px</span>
                  </div>
                  <input
                    type="range"
                    min={96}
                    max={280}
                    step={2}
                    value={fakeUiWarningOffset}
                    onChange={(e) => setFakeUiWarningOffset(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                </label>
              </div>
              <div ref={mockup3Ref} className="p-[8px] w-full [&_*]:shadow-none">
                <div className="relative" style={{ paddingTop: `${fakeUiWarningOffset}px` }}>
                  {fakeUiAnnotateWarning && fakeUiWarningList.length > 0 && (
                    <div className="absolute left-1/2 top-0 z-20 w-[360px] max-w-[calc(100%-16px)] -translate-x-1/2 rounded-lg border border-gray-200 bg-white p-3 text-[11px] text-gray-700">
                      <div className="mb-2 flex items-center justify-between font-bold text-amber-600">
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle size={12} />
                          Issues Detected
                        </div>
                        <div className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[9px] text-amber-700">
                          {fakeUiWarningList.length} issue{fakeUiWarningList.length > 1 ? 's' : ''}
                        </div>
                      </div>
                      <div className="space-y-2">
                        {fakeUiWarningList.map((warning, index) => (
                          <div key={`${warning}-${index}`} className="flex items-start gap-2">
                            <AlertTriangle size={12} className="mt-0.5 shrink-0 text-amber-500" />
                            <span className="font-medium leading-relaxed text-gray-700">{warning}</span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-3 flex flex-col gap-1.5">
                        <button className="w-full rounded bg-slate-100 py-1.5 font-semibold text-slate-700 border border-slate-200">
                          Ask
                        </button>
                        <button className="w-full rounded bg-amber-100 py-1.5 font-bold text-amber-800">
                          Revise
                        </button>
                      </div>
                    </div>
                  )}
                  <StepAnalysisCard
                    step={fakeUiStepAnalysis}
                    level={fakeUiGranularity}
                    onLevelChange={(level) => setFakeUiGranularity(level)}
                    showCoT={showCoT}
                    showCode={false}
                    showLogs={true}
                    viewVersion="v3"
                  />
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '5' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[420px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup5">
              <div className="flex items-center justify-between mb-2 h-7">
                <div className="text-xs font-semibold text-gray-500">L5: Linear Trace (time-ordered)</div>
                <button
                  onClick={() => handleDownloadImage(mockup5Ref, 'mockup_l5_linear')}
                  className="opacity-0 group-hover/mockup5:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div ref={mockup5Ref} className="p-[8px] flex flex-col w-full">
                <div className="bg-[#fbfcff] rounded-[10px] border-2 border-gray-300 flex flex-col font-sans w-full">
                  <div className="px-4 py-3 border-b border-gray-100 bg-white rounded-t-[10px]">
                    <span className="font-semibold text-gray-800 text-[14px]">Implementation and Trace</span>
                  </div>
                  <div className="p-3 space-y-3">
                    {/* Linear stack: each item top-to-bottom in time order */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                        <span className="bg-gray-200 text-gray-600 w-5 h-5 rounded-full flex items-center justify-center text-[9px]">1</span>
                        <Terminal size={10} /> Command 1
                      </div>
                      <div className="bg-gray-900 text-gray-300 rounded-md px-3 py-2 font-mono text-[10px] border border-gray-700">
                        Run data cleaning script
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                        <span className="bg-gray-200 text-gray-600 w-5 h-5 rounded-full flex items-center justify-center text-[9px]">2</span>
                        <Code size={10} /> clean.py
                      </div>
                      <div className="bg-[#f8f9fa] rounded-md border border-gray-200 p-2 font-mono text-[10px] text-gray-600">
                        <span className="text-pink-600">import</span> pandas <span className="text-pink-600">as</span> pd<br />
                        df = pd.read_csv(<span className="text-emerald-600">&quot;data.csv&quot;</span>)<br />
                        df = df.dropna()
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                        <span className="bg-gray-200 text-gray-600 w-5 h-5 rounded-full flex items-center justify-center text-[9px]">3</span>
                        <Terminal size={10} /> Command 2
                      </div>
                      <div className="bg-gray-900 text-gray-300 rounded-md px-3 py-2 font-mono text-[10px] border border-gray-700">
                        Execute EDA and generate plots
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                        <span className="bg-gray-200 text-gray-600 w-5 h-5 rounded-full flex items-center justify-center text-[9px]">4</span>
                        <Code size={10} /> eda.py
                      </div>
                      <div className="bg-[#f8f9fa] rounded-md border border-gray-200 p-2 font-mono text-[10px] text-gray-600">
                        <span className="text-pink-600">import</span> matplotlib.pyplot <span className="text-pink-600">as</span> plt<br />
                        plt.hist(df[<span className="text-emerald-600">&quot;x&quot;</span>])<br />
                        plt.savefig(<span className="text-emerald-600">&quot;plot.png&quot;</span>)
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '8' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[460px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup8">
              <div className="flex items-center justify-between mb-2">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Verify Chat Prompt</div>
                <button
                  onClick={() => handleDownloadImage(mockup6Ref, 'mockup_verify_chat')}
                  className="opacity-0 group-hover/mockup8:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div className="grid gap-3 mb-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Verify file path</span>
                  <input
                    type="text"
                    value={fakeUiVerifyFilePath}
                    onChange={(e) => setFakeUiVerifyFilePath(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Assistant question</span>
                  <input
                    type="text"
                    value={fakeUiVerifyQuestion}
                    onChange={(e) => setFakeUiVerifyQuestion(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Suggested verify options</span>
                  <textarea
                    value={fakeUiVerifyOptionsDraft}
                    onChange={(e) => setFakeUiVerifyOptionsDraft(e.target.value)}
                    className="min-h-[90px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    placeholder="One option per line"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">User reply</span>
                  <textarea
                    value={fakeUiVerifyReply}
                    onChange={(e) => setFakeUiVerifyReply(e.target.value)}
                    className="min-h-[76px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    placeholder="I already recomputed the R2..."
                  />
                </label>
              </div>
              <div className="p-[2px]">
                <div className="space-y-4 rounded-2xl border-2 border-gray-300 bg-[#f8fafc] p-4">
                  <div className="flex gap-3 items-start flex-row">
                    <div className="flex flex-col w-full min-w-0">
                      <div ref={mockup6Ref} className="space-y-4">
                        <div className="rounded-lg px-4 py-3 bg-white text-gray-900 border border-gray-200">
                          <div className="space-y-3">
                            <div className="text-sm text-gray-700">
                              <span className="font-medium text-gray-900">Verify:</span>{' '}
                              <span className="font-mono text-indigo-700 text-xs bg-indigo-50 px-1.5 py-0.5 rounded">
                                {fakeUiVerifyFilePath.split('/').pop() || fakeUiVerifyFilePath}
                              </span>
                            </div>
                            <div className="text-sm text-gray-700">
                              {fakeUiVerifyQuestion.trim() || 'What would you like me to verify?'}
                            </div>
                          </div>
                          <div className="mt-4 pt-3 border-t border-gray-100">
                            <div className="text-xs text-gray-500 font-medium uppercase tracking-wide mb-2">
                              A Few Things to Verify
                            </div>
                            <div className="flex flex-col gap-2">
                              {fakeUiVerifyOptions.map((option, index) => (
                                <button
                                  key={`verify-chat-option-${index}`}
                                  className="w-full text-left text-sm px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 transition-colors"
                                >
                                  {option}
                                </button>
                              ))}
                              <button className="w-full text-left text-sm px-3 py-2 rounded-lg border border-dashed border-gray-300 text-gray-500 hover:text-gray-700 hover:border-gray-400 transition-colors">
                                Type your own thing to verify...
                              </button>
                            </div>
                          </div>
                        </div>
                        <div className="flex">
                          <div className="w-full rounded-2xl border border-gray-200 bg-[#f9fbff] px-4 py-3 text-sm text-gray-700">
                            {fakeUiVerifyReply.trim() || 'I already recomputed the R2 and got a similar result.'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '9' && (
            <ReviseChatPromptMockup
              stepTitle={fakeUiStepTitle}
              warningMessage={fakeUiReviseWarningDraft}
              assistantQuestion={fakeUiReviseQuestion}
              reviseOptionsDraft={fakeUiReviseOptionsDraft}
              reviseOptions={fakeUiReviseOptions}
              customPlan={fakeUiReviseCustomPlan}
              onStepTitleChange={setFakeUiStepTitle}
              onWarningMessageChange={setFakeUiReviseWarningDraft}
              onAssistantQuestionChange={setFakeUiReviseQuestion}
              onReviseOptionsChange={setFakeUiReviseOptionsDraft}
              onCustomPlanChange={setFakeUiReviseCustomPlan}
              captureRef={mockup5Ref}
              onCapture={() => handleDownloadImage(mockup5Ref, 'mockup_revise_chat')}
            />
            )}

            {fakeUiMockup === '10' && (
            <div className="flex flex-col gap-2 relative mx-auto w-[500px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup10">
              <div className="flex items-center justify-between mb-2">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Warning Ask Flow</div>
                <button
                  onClick={() => handleDownloadImage(mockup4Ref, 'mockup_warning_reply')}
                  className="opacity-0 group-hover/mockup10:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div className="grid gap-3 mb-3">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">User prompt</span>
                  <input
                    type="text"
                    value={fakeUiWarningAskPrompt}
                    onChange={(e) => setFakeUiWarningAskPrompt(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Reply title</span>
                  <input
                    type="text"
                    value={fakeUiWarningReplyTitle}
                    onChange={(e) => setFakeUiWarningReplyTitle(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Reply body</span>
                  <textarea
                    value={fakeUiWarningReplyBody}
                    onChange={(e) => setFakeUiWarningReplyBody(e.target.value)}
                    className="min-h-[96px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Relevant files</span>
                  <textarea
                    value={fakeUiWarningRelevantFilesDraft}
                    onChange={(e) => setFakeUiWarningRelevantFilesDraft(e.target.value)}
                    className="min-h-[88px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
                    placeholder="One file per line"
                  />
                </label>
              </div>
              <div className="p-[2px]">
                <div className="space-y-4 rounded-2xl border-2 border-gray-300 bg-[#f8fafc] p-4">
                  <div className="flex gap-3 items-start flex-row-reverse">
                    <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 bg-gray-900 text-white">
                      <span className="text-xs font-bold">YOU</span>
                    </div>
                    <div className="flex flex-col max-w-[85%]">
                      <div className="rounded-lg px-4 py-3 bg-white text-gray-900 border border-gray-200">
                        <StructuredUserMessage
                          prompt={fakeUiWarningAskPrompt.trim() || `Ask about warnings in "${fakeUiStepTitle || 'Feature Engineering'}"`}
                          sections={[
                            {
                              label: 'Warnings',
                              content: (fakeUiWarningList.length > 0
                                ? fakeUiWarningList
                                : ['Invalid Categorical Interaction Encoding: the script multiplies categorical codes to create interaction features, which introduces arbitrary numeric relationships and collisions that do not reflect true interactions.']
                              ).join('\n'),
                            },
                          ]}
                        />
                      </div>
                      <div className="text-xs mt-1 text-right text-gray-500">2:45 PM</div>
                    </div>
                  </div>
                  <div ref={mockup4Ref} className="flex gap-3 items-start">
                    <div className="flex flex-col w-full min-w-0">
                      <div className="rounded-lg px-4 py-3 bg-white text-gray-900 border border-gray-200">
                        <div className="mb-3 flex items-center gap-2 text-amber-700">
                          <AlertTriangle size={16} />
                          <span className="text-[15px] font-bold">{fakeUiWarningReplyTitle}</span>
                        </div>
                        <p className="text-[15px] text-gray-700 leading-relaxed font-semibold">
                          {fakeUiWarningReplyBody}
                        </p>
                        {fakeUiWarningRelevantFiles.length > 0 && (
                          <div className="mt-4 rounded-xl border border-gray-200 bg-slate-50 px-3 py-3">
                            <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">
                              Relevant Files
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {fakeUiWarningRelevantFiles.map((fileName, index) => (
                                <button
                                  key={`${fileName}-${index}`}
                                  type="button"
                                  className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-100"
                                >
                                  <FileIcon size={12} className="text-gray-500" />
                                  <span>{fileName}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            )}

            {fakeUiMockup === '11' && (
            <PlainChatReplyMockup
              title="Plain Chat Reply"
              replyTitle={fakeUiBackgroundTitle}
              replyBody={fakeUiBackgroundSubtitle}
              relevantFile={fakeUiBackgroundHint}
              onReplyTitleChange={setFakeUiBackgroundTitle}
              onReplyBodyChange={setFakeUiBackgroundSubtitle}
              onRelevantFileChange={setFakeUiBackgroundHint}
              captureRef={mockup6Ref}
              onCapture={() => handleDownloadImage(mockup6Ref, 'mockup_chat_background')}
            />
            )}

            {fakeUiMockup === '12' && (
            <VerifyContextMenuMockup
              title="Verify Context Menu"
              fileName={fakeUiVerifyContextFile}
              selectedText={fakeUiVerifyContextSelection}
              onFileNameChange={setFakeUiVerifyContextFile}
              onSelectedTextChange={setFakeUiVerifyContextSelection}
              captureRef={mockup7Ref}
              onCapture={() => handleDownloadImage(mockup7Ref, 'mockup_verify_context_menu')}
            />
            )}

            {fakeUiMockup === '6' && (
            <div className="flex flex-col gap-3 relative mx-auto w-[720px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup6">
              <div className="flex items-center justify-between mb-1 gap-4">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Uploaded Image in Browser Frame</div>
                <button
                  onClick={() => handleDownloadImage(mockup6Ref, 'mockup_uploaded_browser_frame')}
                  disabled={!fakeUiImageUrl}
                  className="opacity-0 group-hover/mockup6:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200 disabled:opacity-40 disabled:hover:bg-indigo-50"
                >
                  <Download size={14} /> Capture
                </button>
              </div>

              {uploadedImageFiles.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {uploadedImageFiles.map((file, index) => (
                    <button
                      key={`${file.name}-${index}`}
                      onClick={() => setFakeUiImageIndex(index)}
                      className={`max-w-[220px] truncate rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        index === fakeUiImageIndex
                          ? 'bg-[#e7eef9] text-[#35506a] border-[#9eb2c8]'
                          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {file.name}
                    </button>
                  ))}
                </div>
              )}

              <div ref={mockup6Ref} className="p-[8px] w-full">
                {fakeUiImageUrl ? (
                  <BrowserImageFrame src={fakeUiImageUrl} title={selectedFakeUiImage?.name || 'Uploaded image'} />
                ) : (
                  <div className="rounded-[22px] border-2 border-dashed border-gray-300 bg-[#f6f8fb] px-8 py-14 text-center text-gray-500">
                    <div className="text-sm font-semibold">Upload at least one image file to preview it here.</div>
                    <div className="text-xs mt-2">PNG, JPG, GIF, WEBP, or SVG will appear in the browser-style frame.</div>
                  </div>
                )}
              </div>
            </div>
            )}

            {fakeUiMockup === '7' && (
            <div className="flex flex-col gap-3 relative mx-auto w-[1180px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup7">
              <div className="flex items-center justify-between mb-1 gap-4">
                <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Behavior Interaction Timeline</div>
                <button
                  onClick={() => handleDownloadImage(mockup7Ref, 'mockup_behavior_interaction_timeline')}
                  className="opacity-0 group-hover/mockup7:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
                >
                  <Download size={14} /> Capture
                </button>
              </div>
              <div ref={mockup7Ref} className="p-[8px] w-full">
                <BehaviorInteractionMockup />
              </div>
            </div>
            )}
          </div>
          </div>
        </div>
      </Modal>

    </div>
  )
}

export default App
