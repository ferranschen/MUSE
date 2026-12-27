import React, { useRef, useState } from 'react'
import { Activity, Zap, CheckCircle2, Layers, AlertTriangle, Code, Lightbulb, ChevronRight, ChevronDown, Terminal, X, ZoomIn, FileCode, FileText, FileJson, Image as ImageIcon, File as FileIcon, Sparkles } from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, ScatterChart, Scatter, ZAxis, AreaChart, Area
} from 'recharts'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { GranularityLevel, GranularityData, EnrichedStep } from '../types'
import { GranularitySlider } from './GranularitySlider';
import { trackUserAction } from '../utils/userActionTracker';
import { filterFrontendVisiblePaths, isHiddenFromFrontend } from '../utils/fileVisibility'

// --- StepChart Component ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const StepChart = ({ type, data }: { type: string, data: any[] }) => (
  <div className="h-48 w-full mt-2 bg-gray-50/50 rounded-lg border border-gray-100 p-2">
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      {type === 'bar' ? (
        <BarChart data={data} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey={data[0]?.name ? 'name' : 'f'} fontSize={10} tickLine={false} axisLine={false} />
          <YAxis fontSize={10} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontSize: '10px' }} />
          <Bar dataKey={data[0]?.count ? 'count' : 'v'} fill="#1f2937" radius={[4, 4, 0, 0]} />
        </BarChart>
      ) : type === 'line' ? (
        <LineChart data={data} margin={{ top: 5, right: 5, left: -30, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="t" fontSize={10} tickLine={false} axisLine={false} />
          <YAxis fontSize={10} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '10px' }} />
          <Line type="monotone" dataKey="v" stroke="#374151" strokeWidth={2} dot={{ fill: '#374151', r: 3 }} />
        </LineChart>
      ) : type === 'area' ? (
        <AreaChart data={data} margin={{ top: 5, right: 5, left: -30, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis dataKey="t" fontSize={10} tickLine={false} axisLine={false} />
          <YAxis fontSize={10} tickLine={false} axisLine={false} />
          <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '10px' }} />
          <Area type="monotone" dataKey="v" stroke="#4b5563" fill="#4b5563" fillOpacity={0.1} />
        </AreaChart>
      ) : (
        <ScatterChart margin={{ top: 5, right: 5, left: -30, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis type="number" dataKey="x" fontSize={10} tickLine={false} axisLine={false} />
          <YAxis type="number" dataKey="y" fontSize={10} tickLine={false} axisLine={false} />
          <ZAxis type="number" dataKey="z" range={[50, 200]} />
          <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', fontSize: '10px' }} />
          <Scatter name="Data" data={data} fill="#111827" />
        </ScatterChart>
      )}
    </ResponsiveContainer>
  </div>
)

// --- ReviseDialog Component ---
export function ReviseDialog({
  warnings, suggestions, onConfirm, onCancel
}: {
  warnings: string[]
  suggestions: string[]
  onConfirm: (plan: string) => void
  onCancel: () => void
}) {
  const [selected, setSelected] = useState<string | null>(suggestions[0] ?? null)
  const [custom, setCustom] = useState('')
  const isCustom = selected === '__custom__'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <div className="bg-white rounded-xl shadow-2xl border border-gray-200 w-[480px] p-6">
        <h3 className="font-bold text-gray-900 mb-1">Revise Step</h3>
        <p className="text-xs text-gray-500 mb-4">The pipeline will stop and re-run from this step with your chosen fix.</p>
        <div className="bg-amber-50 border border-amber-100 rounded-lg p-3 mb-4 text-xs text-amber-800 space-y-1">
          {warnings.map((w, i) => <div key={`all-${i}`}>• {w}</div>)}
        </div>
        <div className="space-y-2 mb-3">
          {suggestions.map((s, i) => (
            <label key={i} className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer text-sm transition-all
              ${selected === s ? 'border-indigo-400 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`}>
              <input type="radio" name="plan" value={s} checked={selected === s}
                onChange={() => setSelected(s)} className="mt-0.5 accent-indigo-600" />
              <span>{s}</span>
            </label>
          ))}
          <label className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer text-sm transition-all
            ${isCustom ? 'border-indigo-400 bg-indigo-50' : 'border-gray-200 hover:bg-gray-50'}`}>
            <input type="radio" name="plan" value="__custom__" checked={isCustom}
              onChange={() => setSelected('__custom__')} className="mt-0.5 accent-indigo-600" />
            <span className="text-gray-500 italic">Write my own plan...</span>
          </label>
        </div>
        {isCustom && (
          <textarea className="w-full border border-gray-200 rounded-lg p-2 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-indigo-300 mb-3"
            rows={3} placeholder="Describe what should be changed..." value={custom}
            onChange={e => setCustom(e.target.value)} autoFocus />
        )}
        <div className="flex gap-2 justify-end">
          <button onClick={onCancel} className="px-4 py-1.5 rounded-lg text-sm text-gray-600 border border-gray-200 hover:bg-gray-50">Cancel</button>
          <button
            disabled={isCustom ? !custom.trim() : !selected}
            onClick={() => onConfirm(isCustom ? custom : selected!)}
            className="px-4 py-1.5 rounded-lg text-sm bg-indigo-600 text-white font-bold hover:bg-indigo-500 disabled:opacity-40">
            Revise &amp; Rerun
          </button>
        </div>
      </div>
    </div>
  )
}

// --- Helper Components ---
export const StatusBadge = ({
  status, warnings, onAsk, onRevise,
}: {
  status: string,
  warnings?: string[],
  onAsk?: () => void,
  onRevise?: () => void
}) => {
  const colors = {
    pending: 'bg-gray-100 text-gray-500',
    active: 'bg-blue-100 text-blue-700 animate-pulse',
    success: 'bg-green-100 text-green-700',
    error: 'bg-red-100 text-red-700',
    warning: 'bg-amber-100 text-amber-700 border border-amber-200',
  }

  const [open, setOpen] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setOpen(true);
  };
  const hide = () => {
    hideTimer.current = setTimeout(() => setOpen(false), 150);
  };

  if (status === 'success') return null;

  return (
    <div className="relative w-fit">
      <span
        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider cursor-default ${colors[status as keyof typeof colors] || colors.pending}`}
        onMouseEnter={show}
        onMouseLeave={hide}
      >
        {status}
      </span>
      {open && status === 'warning' && warnings && warnings.length > 0 && (
        <div
          className="absolute top-full right-0 mt-2 w-80 p-3 bg-white text-gray-700 text-[11px] rounded-lg border border-gray-200 shadow-2xl z-50"
          onMouseEnter={show}
          onMouseLeave={hide}
        >
          <div className="font-bold text-amber-600 mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5"><AlertTriangle size={12} /> Issues Detected</div>
            <div className="bg-amber-50 text-amber-700 px-1.5 py-0.5 rounded text-[9px] border border-amber-200">{warnings.length} issues</div>
          </div>
          <ul className="ml-0 space-y-2 mb-3 text-gray-600 max-h-48 overflow-y-auto pr-2 break-words text-left whitespace-normal">
            {warnings.map((w, i) => (
              <li key={`all-${i}`} className="flex items-start gap-2">
                <AlertTriangle size={12} className="text-amber-500 mt-0.5 shrink-0" />
                <span dangerouslySetInnerHTML={{ __html: w.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') }} />
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-1.5">
            <button
              onClick={(e) => { e.stopPropagation(); onAsk?.(); }}
              className="w-full py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded font-semibold transition-colors flex items-center justify-center gap-1.5 border border-slate-200"
            >
              <Zap size={10} className="fill-current" />
              Why this warning?
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onRevise?.(); }}
              className="w-full py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 rounded font-bold transition-colors flex items-center justify-center text-[10px]"
            >
              Revise
            </button>
          </div>
          <div className="absolute bottom-full right-4 border-8 border-transparent border-b-white" />
        </div>
      )}
    </div>
  )
}



export const Level1Outcome = ({ data, artifacts, stepId, onAskAboutWarning, onRevise, level, onLevelChange, stepNumber }: {
  data: GranularityData['l1_outcome'],
  artifacts?: GranularityData['richArtifacts'],
  stepId: string,
  onAskAboutWarning?: (stepId: string, warnings: string[]) => void,
  onRevise?: (stepId: string) => void,
  level: number,
  onLevelChange?: (newLevel: GranularityLevel, e: React.MouseEvent | React.ChangeEvent) => void,
  stepNumber?: number
}) => {
  return (
  <div className="flex flex-col">
    <div className="flex items-center justify-between p-2 min-h-[50px] gap-3 text-left">
      <div className="flex items-center gap-3 flex-1 min-w-0 overflow-hidden">
        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold border transition-colors flex-shrink-0
          ${data.status === 'active' || (data.status === 'pending' && (data.label?.includes('Generating') || !data.label))
            ? 'bg-gray-900 text-white border-gray-900 animate-pulse'
            : (data.status === 'success' || data.status === 'warning') ? 'bg-gray-50 text-gray-300 border-gray-100' : 'bg-gray-100 text-gray-500 border-gray-200'
          }`}>
          <CheckCircle2 size={14} className={(data.status === 'success' || data.status === 'warning') ? "text-gray-900" : ""} />
        </div>
        <span className={`font-bold text-lg leading-tight truncate ${data.status === 'active' ? 'text-gray-900' : 'text-gray-800'}`} title={data.label || "Initializing Step..."}>
          {stepNumber ? `${stepNumber}. ` : ''}{data.label || "Initializing Step..."}
        </span>
      </div>
      <div className="flex gap-2.5 items-center whitespace-nowrap flex-shrink-0">
        <div className="flex items-center h-[32px]">
          <StatusBadge
            status={data.status}
            warnings={data.warnings}
            onAsk={() => {
              const warnings = data.warnings || []
              trackUserAction('ask_about_warning', {
                source: 'step_analysis',
                stepId,
                warningCount: warnings.length,
                warningsPreview: warnings.slice(0, 3),
              })
              onAskAboutWarning?.(stepId, warnings)
            }}
            onRevise={() => onRevise?.(stepId)}
          />
        </div>

        {onLevelChange && (
          <GranularitySlider
            level={level}
            onLevelChange={onLevelChange}
            context={stepId}
            className="bg-gray-50/50 border-gray-200 hover:border-gray-300 max-w-[180px]"
            size="sm"
          />
        )}

      </div>
    </div>

    {/* Always Visible Artifacts (if generic/visual) */}
    {data.status === 'success' && artifacts && artifacts.image && (
      <div className="px-4 pb-3 animate-in fade-in slide-in-from-top-1 duration-500">
        <div className="relative group/image inline-block">
          <img
            src={artifacts.image}
            alt="Result Artifact"
            className="h-20 w-auto rounded border border-gray-200 shadow-sm cursor-help transition-all group-hover/image:opacity-80"
          />

          {/* Tooltip */}
          <div className="absolute bottom-full left-0 mb-2 w-max max-w-sm p-2 bg-white rounded-lg shadow-xl border border-gray-200 opacity-0 group-hover/image:opacity-100 transition-all z-50 pointer-events-none translate-y-2 group-hover/image:translate-y-0">
            {artifacts.imageTooltip && (
              <div className="text-xs font-bold text-gray-700 mb-2">{artifacts.imageTooltip}</div>
            )}
            <img
              src={artifacts.image}
              alt="Artifact Large"
              className="w-full h-auto rounded shadow-sm border border-gray-100"
            />
            <div className="absolute top-full left-4 border-8 border-transparent border-t-white drop-shadow-sm filter" />
          </div>
        </div>
      </div>
    )}
  </div>
  )
}


// --- Level Component Definitions ---

const handleDragStart = (e: React.DragEvent, text: string, type: string = 'text') => {
  e.stopPropagation();
  const payload = JSON.stringify({ type, content: text });
  e.dataTransfer.setData('application/json', payload);
  e.dataTransfer.setData('text/plain', text);
  e.dataTransfer.effectAllowed = 'copy';
  trackUserAction('drag_start', { source: 'step_analysis', type, preview: text.slice(0, 120) });
}

const LevelLoadingSpinner = ({ label }: { label: string }) => (
  <div className="px-5 pb-2 text-left animate-in fade-in duration-200">
    <div className="text-[10px] font-bold text-gray-400 uppercase mb-2 tracking-widest">{label}</div>
    <div className="flex items-center gap-2 text-xs text-gray-400">
      <svg className="animate-spin h-3 w-3 text-indigo-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
      </svg>
      <span className="text-gray-400 italic">Summarizing...</span>
    </div>
  </div>
)

export const Level2Strategy = ({
  data,
  onAskContextMenu,
}: {
  data: string,
  onAskContextMenu?: (e: React.MouseEvent, payload: { type: string, content: string }) => void,
}) => (
  <div className="px-5 pb-2 text-left animate-in fade-in duration-300">
    <div className="text-[10px] font-bold text-gray-400 uppercase mb-2 tracking-widest flex items-center gap-1.5">
      <Layers size={10} /> SUMMARY
    </div>
    <div
      draggable
      onDragStart={(e) => handleDragStart(e, data, 'summary')}
      onContextMenu={(e) => onAskContextMenu?.(e, { type: 'summary', content: data })}
      className="text-gray-700 text-sm font-medium italic border-l-2 border-indigo-200 pl-3 py-1 bg-indigo-50/30 rounded-r cursor-grab active:cursor-grabbing hover:bg-indigo-50/50 transition-colors"
    >
      {data}
    </div>
  </div>
)

export const Level3Tactics = ({
  data,
  onAskContextMenu,
}: {
  data: string[],
  onAskContextMenu?: (e: React.MouseEvent, payload: { type: string, content: string }) => void,
}) => (
  <div className="px-5 pb-2 text-left animate-in fade-in duration-300 delay-75">
    <div className="text-[10px] font-bold text-gray-400 uppercase mb-2 tracking-widest flex items-center gap-1.5">
      <Activity size={10} /> HIGH LEVEL PLAN
    </div>
    <div className="text-sm text-gray-600 pl-4 border-l-2 border-indigo-100 space-y-2 my-2">
      {data.map((tactic, i) => (
        <div
          key={i}
          draggable
          onDragStart={(e) => handleDragStart(e, tactic, 'plan')}
          onContextMenu={(e) => onAskContextMenu?.(e, { type: 'plan', content: tactic })}
          className="flex gap-2 cursor-grab active:cursor-grabbing hover:bg-gray-50 rounded p-1 -ml-1"
        >
          <span className="text-indigo-400 font-mono select-none flex-shrink-0 text-xs mt-0.5">{i + 1}.</span>
          <span className="leading-relaxed">{tactic}</span>
        </div>
      ))}
    </div>
  </div>
)

const _fileIcon = (name: string) => {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'py') return <FileCode size={8} className="shrink-0" />
  if (['md', 'txt'].includes(ext)) return <FileText size={8} className="shrink-0" />
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(ext)) return <ImageIcon size={8} className="shrink-0" />
  if (['json', 'csv'].includes(ext)) return <FileJson size={8} className="shrink-0" />
  return <FileIcon size={8} className="shrink-0" />
}

const _languageFromFile = (name: string) => {
  const ext = (name.split('.').pop() || '').toLowerCase()
  if (ext === 'py') return 'python'
  if (ext === 'ts') return 'typescript'
  if (ext === 'tsx') return 'tsx'
  if (ext === 'js') return 'javascript'
  if (ext === 'jsx') return 'jsx'
  if (ext === 'json') return 'json'
  if (ext === 'md') return 'markdown'
  if (ext === 'sh') return 'bash'
  if (ext === 'sql') return 'sql'
  if (ext === 'yaml' || ext === 'yml') return 'yaml'
  if (ext === 'csv' || ext === 'txt') return 'text'
  return 'text'
}

const CODE_CUSTOM_STYLE = {
  margin: 0,
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 8,
  color: '#4b5563',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  lineHeight: 1.55,
}

const CODE_LINE_NUMBER_STYLE = {
  color: '#9ca3af',
  minWidth: '2em',
  paddingRight: '10px',
}

const emitAskAiContext = (type: string, content: string) => {
  window.dispatchEvent(new CustomEvent('app:add-context', { detail: { type, content } }))
  trackUserAction('ask_ai_context', { source: 'step_analysis', type, preview: content.slice(0, 120) })
}

const FileBadge = ({
  file,
  onClick,
  onAskContextMenu,
}: {
  file: string,
  onClick?: (file: string) => void,
  onAskContextMenu?: (e: React.MouseEvent, payload: { type: string, content: string }) => void,
}) => {
  if (isHiddenFromFrontend(file)) return null
  return (
    <span className="relative inline-block">
      <button
        draggable
        onDragStart={(e) => { e.stopPropagation(); handleDragStart(e, file, 'file'); }}
        onClick={(e) => { e.stopPropagation(); onClick?.(file); }}
        onContextMenu={(e) => {
          e.stopPropagation()
          onAskContextMenu?.(e, { type: 'file', content: file })
        }}
        className="inline-flex items-center gap-1 px-1.5 py-0 mx-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] text-indigo-700 font-mono align-baseline cursor-grab active:cursor-grabbing hover:bg-indigo-100 transition-colors select-none"
        title={`Click to open in editor · right-click Ask AI · drag to chat`}
      >
        {_fileIcon(file)} {file}
      </button>
    </span>
  );
}

export const Level4Operation = ({
  data,
  tactics = [],
  onFileClick,
  onAskContextMenu,
}: {
  data: GranularityData['l4_operation'],
  tactics?: string[],
  onFileClick?: (file: string) => void,
  onAskContextMenu?: (e: React.MouseEvent, payload: { type: string, content: string }) => void,
}) => {
  const renderWithInlineFiles = (text: string, files: string[]) => {
    const visibleFiles = filterFrontendVisiblePaths(files)
    if (!visibleFiles || visibleFiles.length === 0) return text;
    const pattern = new RegExp(`(${visibleFiles.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
    const parts = text.split(pattern);
    return parts.map((part, i) => {
      if (visibleFiles.includes(part)) {
        return <FileBadge key={i} file={part} onClick={onFileClick} onAskContextMenu={onAskContextMenu} />;
      }
      return part;
    });
  };

  const grouped = React.useMemo(() => {
    const normalizedTactics = tactics.length > 0 ? tactics : ['Detailed Actions']
    const buckets = normalizedTactics.map((tactic, idx) => ({
      tactic,
      index: idx + 1,
      ops: [] as GranularityData['l4_operation'],
    }))
    for (const op of data) {
      const idx0 = Math.max(0, Math.min(buckets.length - 1, ((op.tactic_index ?? 1) - 1)))
      buckets[idx0].ops.push(op)
    }
    return buckets.filter((b) => b.ops.length > 0 || tactics.length > 0)
  }, [data, tactics])

  return (
    <div className="px-5 pb-2 text-left animate-in fade-in duration-300 delay-100">
      <div className="text-[10px] font-bold text-gray-400 uppercase mb-2 tracking-widest flex items-center gap-1.5">
        <Zap size={10} /> HIGH-LEVEL PLAN & DETAILED ACTIONS
      </div>
      <div className="space-y-2 my-2">
        {grouped.map((bucket) => (
          <div key={bucket.index} className="pl-4 border-l-2 border-indigo-100">
            <div
              draggable
              onDragStart={(e) => handleDragStart(e, bucket.tactic, 'plan')}
              onContextMenu={(e) => onAskContextMenu?.(e, { type: 'plan', content: bucket.tactic })}
              className="text-sm text-gray-600 flex items-start gap-2 cursor-grab active:cursor-grabbing hover:bg-gray-50 rounded p-1 -ml-1"
            >
              <span className="text-indigo-400 font-mono text-xs mt-0.5">{bucket.index}.</span>
              <span>{bucket.tactic}</span>
            </div>

            <div className="pl-5 mt-1 space-y-1.5">
              {bucket.ops.map((op, i) => (
                <div
                  key={`${bucket.index}-${i}`}
                  draggable
                  onDragStart={(e) => handleDragStart(e, op.action, 'action')}
                  onContextMenu={(e) => onAskContextMenu?.(e, { type: 'action', content: op.action })}
                  className="flex gap-2 items-start text-sm text-gray-600 cursor-grab active:cursor-grabbing hover:bg-gray-50 rounded p-1 -ml-1"
                >
                  <span className="mt-1.5 w-1 h-1 rounded-full bg-indigo-300 flex-shrink-0" />
                  <span className="leading-relaxed">
                    {renderWithInlineFiles(op.action, op.files)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

const _isCommand = (name: string) => /^Command\s+\d+/i.test(name)

export const Level5Trace = ({
  data,
  images,
  showThoughts = true,
  showCode = true,
  showLogs = true,
  onAskContextMenu,
}: {
  data: GranularityData['l5_trace'],
  images?: string[],
  showThoughts?: boolean,
  showCode?: boolean,
  showLogs?: boolean,
  onAskContextMenu?: (e: React.MouseEvent, payload: { type: string, content: string }) => void,
}) => {
  const [lightbox, setLightbox] = React.useState<string | null>(null)
  const codeFiles = data.code_files && data.code_files.length > 0 ? data.code_files : (data.code ? [{ name: 'Script', content: data.code }] : [])

  return (
    <div className="px-5 pb-2 text-left animate-in fade-in duration-300 delay-150">
      <div className="text-[10px] font-bold text-gray-400 uppercase mb-2 tracking-widest flex items-center gap-1.5">
        <Code size={10} /> IMPLEMENTATION AND TRACE
      </div>
      <div className="mt-2 space-y-4">
        {/* Thoughts Section */}
        {showThoughts && data.thoughts && (
          <div
            draggable
            onDragStart={(e) => handleDragStart(e, data.thoughts!, 'thought')}
            onContextMenu={(e) => onAskContextMenu?.(e, { type: 'thought', content: data.thoughts! })}
            className="bg-amber-50/50 border border-amber-100 rounded-lg p-3 text-sm text-gray-700 italic cursor-grab active:cursor-grabbing hover:bg-amber-50/80 transition-colors"
          >
            <div className="flex items-center gap-1.5 mb-1 text-amber-600 font-bold uppercase text-[10px] tracking-wider">
              <Lightbulb size={12} /> Thoughts
            </div>
            {data.thoughts}
          </div>
        )}

        {/* Code Files + Commands — Linear top-to-bottom (time-ordered) */}
        {showCode && codeFiles.length > 0 && (
          <div className="space-y-3">
            {codeFiles.map((f, i) => {
              const isCmd = _isCommand(f.name)
              return (
                <div key={i} className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                    <span className="bg-gray-200 text-gray-600 w-5 h-5 rounded-full flex items-center justify-center text-[9px] shrink-0">{i + 1}</span>
                    {isCmd ? <Terminal size={10} /> : <Code size={10} />}
                    {f.name.split('/').pop() ?? f.name}
                  </div>
                  <div
                    draggable
                    onDragStart={(e) => handleDragStart(e, f.content, 'code')}
                    onContextMenu={(e) => onAskContextMenu?.(e, { type: 'code', content: f.content })}
                    className={`cursor-grab active:cursor-grabbing transition-colors rounded-lg overflow-hidden
                      ${isCmd ? 'bg-gray-900 text-gray-300 border border-gray-700 px-3 py-2 font-mono text-[11px] hover:border-gray-600' : 'hover:bg-gray-50/50 border border-gray-200'}`}
                  >
                    {isCmd ? (
                      <div className="break-words">{f.content}</div>
                    ) : (
                      <div className="overflow-x-auto">
                        <SyntaxHighlighter
                          // eslint-disable-next-line @typescript-eslint/no-explicit-any
                          style={oneLight as any}
                          language={_languageFromFile(f.name)}
                          showLineNumbers
                          wrapLongLines
                          lineNumberStyle={CODE_LINE_NUMBER_STYLE}
                          customStyle={{ ...CODE_CUSTOM_STYLE, borderRadius: 0, border: 'none', fontSize: '11px', padding: 12 }}
                        >
                          {f.content}
                        </SyntaxHighlighter>
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Raw Logs Section */}
        {showLogs && data.logs && data.logs.length > 0 && (
          <div
            draggable
            onDragStart={(e) => handleDragStart(e, data.logs!.join('\n'), 'log')}
            onContextMenu={(e) => onAskContextMenu?.(e, { type: 'log', content: data.logs!.join('\n') })}
            className="border border-gray-200 rounded-lg overflow-hidden bg-gray-900 text-gray-300 cursor-grab active:cursor-grabbing hover:border-gray-700 transition-colors"
          >
            <div className="bg-black/20 px-3 py-2 border-b border-white/10 flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
              <span className="text-[10px] font-bold text-gray-400 uppercase">System Logs</span>
            </div>
            <div className="p-3 font-mono text-[10px] leading-relaxed max-h-48 overflow-y-auto">
              {data.logs.map((log, i) => (
                <div key={i} className="border-b border-white/5 last:border-0 pb-0.5 mb-0.5 break-all">{log}</div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Generated Plots gallery — shown at bottom of L5 */}
      {images && images.length > 0 && (
        <div className="mt-3 pb-3 animate-in fade-in duration-500">
          <div className="text-[10px] font-bold text-gray-400 uppercase mb-2 tracking-widest flex items-center gap-1.5">
            <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>
            GENERATED PLOTS
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {images.map((src, i) => {
              const filename = src.split('/').pop() ?? `plot-${i}`
              return (
                <div
                  key={i}
                  className="relative group/img flex-shrink-0 cursor-zoom-in"
                  onClick={() => setLightbox(src)}
                >
                  <img
                    src={src}
                    alt={filename}
                    className="h-28 w-auto rounded border border-gray-200 shadow-sm transition-all group-hover/img:shadow-md group-hover/img:scale-[1.02]"
                  />
                  <div className="absolute inset-0 rounded bg-black/0 group-hover/img:bg-black/20 transition-colors flex items-center justify-center">
                    <ZoomIn size={18} className="text-white opacity-0 group-hover/img:opacity-100 transition-opacity drop-shadow" />
                  </div>
                  <div className="absolute bottom-1 left-0 right-0 px-1">
                    <div className="text-[8px] text-white font-mono opacity-0 group-hover/img:opacity-100 transition-opacity text-center truncate drop-shadow">{filename}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Lightbox modal */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6 animate-in fade-in duration-200"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative max-w-5xl max-h-full flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setLightbox(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors z-10"
            >
              <X size={16} />
            </button>
            <img
              src={lightbox}
              alt="plot"
              className="max-w-full max-h-[80vh] w-auto h-auto rounded-lg shadow-2xl object-contain"
            />
            <div className="text-xs text-gray-400 font-mono">{lightbox.split('/').pop()}</div>
          </div>
        </div>
      )}
    </div>
  )
}


// eslint-disable-next-line react-refresh/only-export-components
export const getLevelTitle = (level: number) => {
  switch (level) {
    case 1: return 'Title';
    case 2: return 'Summary';
    case 3: return 'High Level Plan';
    case 4: return 'High-Level Plan & Detailed Actions';
    case 5: return 'Implementation and Trace';
    default: return '';
  }
}

interface StepAnalysisCardProps {
  step: EnrichedStep;
  level: GranularityLevel;
  isSelected?: boolean;
  isAnchored?: boolean;
  onClick?: () => void;
  onLevelChange?: (level: GranularityLevel, e: React.MouseEvent | React.ChangeEvent) => void;
  onAskAboutWarning?: (stepId: string, warnings: string[]) => void;
  onRevise?: (stepId: string, stepOrder: number) => void;
  onFileClick?: (filename: string) => void;
  isPaused?: boolean;
  onPauseToggle?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  showPlan?: boolean;
  showCoT?: boolean;
  showCode?: boolean;
  showLogs?: boolean;
  stepNumber?: number;
  onQuestionAnswer?: (stepId: string, answer: string) => void;
}


// --- Tree View (V2) ---
// --- Tree View (V2: LangSmith Style) ---
export const TreeNode = ({
  label,
  icon: Icon,
  children,
  defaultCollapsed = false,
  meta,
  details,
  type = 'default',
  latency,
  tokens
}: {
  label: React.ReactNode,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  icon?: any,
  children?: React.ReactNode,
  defaultCollapsed?: boolean,
  meta?: React.ReactNode, // Can be status badge or text
  details?: React.ReactNode,
  type?: 'default' | 'run' | 'tool' | 'llm',
  latency?: string,
  tokens?: string
}) => {
  const [isCollapsed, setIsCollapsed] = React.useState(defaultCollapsed);
  const [showDetails, setShowDetails] = React.useState(false);

  // Type-based styling
  const typeStyles = {
    default: "text-gray-700",
    run: "text-green-700 font-bold", // Main Agent Run
    tool: "text-blue-700", // Tool Call
    llm: "text-amber-700", // LLM Call
  };

  const iconColor = {
    default: "text-gray-400",
    run: "text-green-600",
    tool: "text-blue-500",
    llm: "text-amber-500",
  }

  return (
    <div className="relative pl-4">
      {/* Vertical Line for children connection (if not root of this subtree) */}
      <div className="absolute left-[7px] top-0 bottom-0 w-px bg-gray-200" />

      {/* Horizontal connector */}
      <div className="absolute left-[7px] top-[18px] w-3 h-px bg-gray-200" />

      <div className={`relative flex items-center gap-2 py-1.5 px-2 group hover:bg-gray-100 rounded -ml-2 transition-colors cursor-pointer select-none ${showDetails ? 'bg-gray-50' : ''}`}
        onClick={(e) => { e.stopPropagation(); setShowDetails(!showDetails); }}
      >
        {/* Expander Arrow */}
        {children ? (
          <button
            onClick={(e) => { e.stopPropagation(); setIsCollapsed(!isCollapsed); }}
            className="z-10 hover:bg-gray-200 rounded w-4 h-4 flex items-center justify-center text-gray-400 transition-colors"
          >
            {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
          </button>
        ) : <div className="w-4 h-4" />} {/* Empty spacer for alignment */}

        {/* Icon */}
        <div className={`p-1 rounded ${type === 'run' ? 'bg-green-100/50' : type === 'tool' ? 'bg-blue-100/50' : type === 'llm' ? 'bg-amber-100/50' : 'bg-gray-100 text-gray-500'}`}>
          {Icon ? <Icon size={12} className={iconColor[type]} /> : <Activity size={12} className={iconColor[type]} />}
        </div>

        {/* Label */}
        <span className={`text-xs font-mono truncate flex-1 ${typeStyles[type]}`}>{label}</span>

        {/* Meta Badges (Latency, Tokens, Status) */}
        <div className="flex items-center gap-2 text-[10px] font-mono shrink-0">
          {latency && <span className="text-gray-400">{latency}</span>}
          {tokens && (
            <div className="flex items-center gap-1 border border-gray-200 rounded px-1.5 py-0.5 text-gray-500">
              <Layers size={8} /> {tokens}
            </div>
          )}
          {meta}
        </div>
      </div>

      {/* Inline Details Pane */}
      {showDetails && details && (
        <div className="ml-6 mb-2 mt-1 bg-gray-50 border border-gray-100 rounded p-3 text-xs font-mono text-gray-600 overflow-x-auto shadow-inner block">
          {details}
        </div>
      )}

      {/* Children Tree */}
      {!isCollapsed && children && (
        <div className="relative">
          {children}
        </div>
      )}
    </div>
  )
}

export const StepAnalysisCard = ({
  step,
  level,
  isSelected,
  isAnchored,
  onClick,
  onLevelChange,
  onAskAboutWarning,
  onRevise,
  onFileClick,
  onContextMenu,
  showCoT = true,
  showCode = true,
  showLogs = true,
  stepNumber,
  viewVersion = 'v3' // Default to standard view
}: StepAnalysisCardProps & { viewVersion?: 'v1' | 'v2.1' | 'v3' }) => {
  const [contextMenu, setContextMenu] = React.useState<{
    x: number,
    y: number,
    payload: { type: string, content: string },
  } | null>(null)

  const handleAskContextMenu = (e: React.MouseEvent, payload: { type: string, content: string }) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, payload })
  }

  React.useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('click', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [contextMenu])

  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={`
        relative transition-all duration-300 border rounded-lg bg-white
        ${isSelected ? 'ring-2 ring-indigo-500 shadow-md border-indigo-200' : 'border-gray-200 hover:border-gray-300'}
        ${isAnchored ? 'shadow-lg bg-indigo-50/10' : 'shadow-sm'}
        cursor-pointer group select-none
      `}
    >
      <div className="pt-2">
        <Level1Outcome
          data={step.granularityData.l1_outcome}
          artifacts={step.granularityData.richArtifacts}
          stepId={step.id}
          onAskAboutWarning={onAskAboutWarning}
          onRevise={(stepId) => onRevise?.(stepId, step.order)}
          level={level}
          onLevelChange={viewVersion === 'v3' ? onLevelChange : undefined}
          stepNumber={stepNumber}
        />

        {/* Meta info chips */}
        {(() => {
          const gd = step.granularityData
          const fileCount = (gd.l5_trace?.code_files ?? []).filter((file) => {
            const name = (file?.name || '').toLowerCase().trim()
            return name.endsWith('.py') && !isHiddenFromFrontend(file?.name || '')
          }).length
          const plotCount = gd.richArtifacts?.images?.length ?? 0
          if (!fileCount && !plotCount && !gd.loading) return null
          return (
            <div className="flex flex-wrap gap-1 px-4 pb-2">
              {fileCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-gray-100 text-gray-500 rounded-full px-2 py-0.5">
                  <svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
                  {fileCount} .py
                </span>
              )}
              {plotCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-indigo-50 text-indigo-500 rounded-full px-2 py-0.5">
                  <svg xmlns="http://www.w3.org/2000/svg" width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>
                  {plotCount} {plotCount === 1 ? 'plot' : 'plots'}
                </span>
              )}
              {gd.loading && (
                <span className="inline-flex items-center gap-1 text-[10px] bg-amber-50 text-amber-500 rounded-full px-2 py-0.5">
                  <svg className="animate-spin h-2 w-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" /></svg>
                  summarizing...
                </span>
              )}
            </div>
          )
        })()}

        {/* Append/Stacking Rendering (Cumulative) */}
        <div className="space-y-1">
          {level >= 2 && (
            step.granularityData.loading && !step.granularityData.l2_strategy
              ? <LevelLoadingSpinner label="STRATEGY" />
              : <Level2Strategy data={step.granularityData.l2_strategy} onAskContextMenu={handleAskContextMenu} />
          )}
          {level >= 3 && level < 4 && (
            step.granularityData.loading && (!step.granularityData.l3_tactics || step.granularityData.l3_tactics.length === 0)
              ? <LevelLoadingSpinner label="PLAN" />
              : <Level3Tactics data={step.granularityData.l3_tactics} onAskContextMenu={handleAskContextMenu} />
          )}
          {level >= 4 && (
            step.granularityData.loading && (!step.granularityData.l4_operation || step.granularityData.l4_operation.length === 0)
              ? <LevelLoadingSpinner label="PLAN & OPERATIONS" />
              : <Level4Operation
                data={step.granularityData.l4_operation}
                tactics={step.granularityData.l3_tactics}
                onFileClick={onFileClick}
                onAskContextMenu={handleAskContextMenu}
              />
          )}
          {level >= 5 && (
            step.granularityData.loading && !step.granularityData.l5_trace?.thoughts
              ? <LevelLoadingSpinner label="TRACE" />
              : <Level5Trace
                data={step.granularityData.l5_trace}
                images={step.granularityData.richArtifacts?.images}
                showThoughts={showCoT}
                showCode={showCode}
                showLogs={showLogs}
                onAskContextMenu={handleAskContextMenu}
              />
          )}
        </div>

      </div>
      {contextMenu && (
        <div
          className="fixed z-[1200] min-w-[170px] rounded-xl border border-gray-200 bg-white shadow-xl p-1.5"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="w-full text-left px-3 py-2 rounded-lg text-sm text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors flex items-center gap-2"
            onClick={() => {
              emitAskAiContext(contextMenu.payload.type, contextMenu.payload.content)
              setContextMenu(null)
            }}
          >
            <span className="w-5 h-5 text-indigo-600 flex items-center justify-center">
              <Sparkles size={12} />
            </span>
            <span className="font-medium">Ask AI</span>
          </button>
        </div>
      )}
    </div>
  )
}
