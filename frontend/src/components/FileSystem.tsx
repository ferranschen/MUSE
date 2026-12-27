import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Folder, File, FileCode, FileJson, FileType, ChevronRight, ChevronDown, Save, RefreshCw, Image as ImageIcon, X, ShieldCheck } from 'lucide-react'
import CodeMirror, { ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'
import { python } from '@codemirror/lang-python'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { sql } from '@codemirror/lang-sql'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { xml } from '@codemirror/lang-xml'
import { yaml } from '@codemirror/lang-yaml'
import { trackUserAction } from '../utils/userActionTracker'
import { isHiddenFromFrontend, normalizeFrontendFileReference } from '../utils/fileVisibility'

interface SessionFileEntry {
  path: string
  name: string
  editable: boolean
  size: number
  readable?: boolean
}

interface FileNode {
  id: string
  name: string
  path: string
  type: 'folder' | 'file'
  children?: FileNode[]
  editable?: boolean
  readable?: boolean
  size?: number
}

interface ProjectFileSystemProps {
  files: File[]
  userId?: string
  sessionId?: string | null
  datasetName?: string
  openFilePath?: string | null
  openFileNonce?: number
  refreshToken?: number
  onPrefillAction?: (prompt: string) => void
  onPrefillWithRef?: (prompt: string, filePath: string, selection: string) => void
}

interface ContextMenuState {
  x: number
  y: number
  selection: string
  filePath: string
}

interface FileContextMenuState {
  x: number
  y: number
  fileName: string
}

const EDITABLE_HINT = 'Open a file to edit or inspect it here.'
const READONLY_HINT = 'Dataset source files open in read-only mode.'

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'])
function getExt(name: string) {
  return (name.split('.').pop() || '').toLowerCase()
}

function isHiddenFromUser(path: string) {
  return isHiddenFromFrontend(path)
}

function isImageFile(name: string) {
  return IMAGE_EXTENSIONS.has(getExt(name))
}

function extensionsForFile(name: string) {
  const ext = getExt(name)
  if (ext === 'py') return [python()]
  if (ext === 'json') return [json()]
  if (ext === 'md' || ext === 'txt') return [markdown()]
  if (ext === 'sql') return [sql()]
  if (ext === 'js') return [javascript()]
  if (ext === 'ts') return [javascript({ typescript: true })]
  if (ext === 'jsx') return [javascript({ jsx: true })]
  if (ext === 'tsx') return [javascript({ typescript: true, jsx: true })]
  if (ext === 'html') return [html()]
  if (ext === 'css') return [css()]
  if (ext === 'xml') return [xml()]
  if (ext === 'yaml' || ext === 'yml') return [yaml()]
  return []
}

function getIcon(node: FileNode) {
  if (node.type === 'folder') return <Folder size={14} className="text-indigo-400 fill-current" />
  if (isImageFile(node.name)) return <ImageIcon size={14} className="text-pink-500" />
  if (node.name.endsWith('.py')) return <FileCode size={14} className="text-yellow-500" />
  if (node.name.endsWith('.json') || node.name.endsWith('.yaml') || node.name.endsWith('.yml') || node.name.endsWith('.csv')) return <FileJson size={14} className="text-green-500" />
  if (node.name.endsWith('.md')) return <FileType size={14} className="text-blue-400" />
  return <File size={14} className="text-gray-400" />
}

function buildTree(files: SessionFileEntry[]): FileNode[] {
  const root: FileNode = { id: 'root', name: 'root', path: '', type: 'folder', children: [] }
  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean)
    let cursor = root
    let acc = ''
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]
      acc = acc ? `${acc}/${part}` : part
      const isLeaf = i === parts.length - 1
      cursor.children ||= []
      let next = cursor.children.find(child => child.path === acc)
      if (!next) {
        next = {
          id: acc,
          name: part,
          path: acc,
          type: isLeaf ? 'file' : 'folder',
          children: isLeaf ? undefined : [],
          editable: isLeaf ? file.editable : undefined,
          readable: isLeaf ? file.readable : undefined,
          size: isLeaf ? file.size : undefined,
        }
        cursor.children.push(next)
        cursor.children.sort((a, b) => {
          if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
          return a.name.localeCompare(b.name)
        })
      }
      cursor = next
    }
  }
  return root.children || []
}

export default function ProjectFileSystem({
  files,
  userId,
  sessionId,
  datasetName,
  openFilePath,
  openFileNonce = 0,
  refreshToken = 0,
  onPrefillAction,
  onPrefillWithRef,
}: ProjectFileSystemProps) {
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null)
  const [sessionFiles, setSessionFiles] = useState<SessionFileEntry[]>([])
  const [datasetFiles, setDatasetFiles] = useState<SessionFileEntry[]>([])
  const [editorPath, setEditorPath] = useState<string | null>(null)
  const [editorContent, setEditorContent] = useState('')
  const [editorDirty, setEditorDirty] = useState(false)
  const [editorLoading, setEditorLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewNotice, setPreviewNotice] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [fileContextMenu, setFileContextMenu] = useState<FileContextMenuState | null>(null)
  const [editorMode, setEditorMode] = useState<'session' | 'dataset'>('session')
  const [imagePreview, setImagePreview] = useState<{ src: string, label: string } | null>(null)
  const [showHiddenFiles, setShowHiddenFiles] = useState(false)
  const editorRef = useRef<ReactCodeMirrorRef | null>(null)

  const hiddenSessionFiles = useMemo(
    () => sessionFiles.filter(file => isHiddenFromUser(file.path)),
    [sessionFiles]
  )

  const visibleSessionFiles = useMemo(
    () => showHiddenFiles ? sessionFiles : sessionFiles.filter(file => !isHiddenFromUser(file.path)),
    [sessionFiles, showHiddenFiles]
  )

  const visibleDatasetFiles = useMemo(
    () => showHiddenFiles ? datasetFiles : datasetFiles.filter(file => !isHiddenFromUser(file.path)),
    [datasetFiles, showHiddenFiles]
  )

  const sessionTree = useMemo(() => buildTree(visibleSessionFiles), [visibleSessionFiles])
  const datasetTree = useMemo(() => buildTree(visibleDatasetFiles), [visibleDatasetFiles])

  const refreshSessionFiles = async () => {
    if (!sessionId) {
      setSessionFiles([])
      return
    }
    const params = new URLSearchParams()
    if (userId) params.set('user_id', userId)
    const res = await fetch(`http://localhost:8000/api/session-files/${encodeURIComponent(sessionId)}?${params}`)
    if (!res.ok) throw new Error(`Failed to load files (${res.status})`)
    const data = await res.json()
    setSessionFiles(data.files || [])
  }

  const refreshDatasetFiles = async () => {
    if (!datasetName) {
      setDatasetFiles([])
      return
    }
    const res = await fetch(`http://localhost:8000/api/dataset-files/${encodeURIComponent(datasetName)}`)
    if (!res.ok) throw new Error(`Failed to load dataset files (${res.status})`)
    const data = await res.json()
    setDatasetFiles(data.files || [])
  }

  const refreshAll = async () => {
    try {
      await Promise.all([refreshSessionFiles(), refreshDatasetFiles()])
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh files')
    }
  }

  const resolvePath = (requestedPath: string, source: 'session' | 'dataset'): string | null => {
    const filesToSearch = source === 'session' ? visibleSessionFiles : visibleDatasetFiles
    const normalizedRequest = normalizeFrontendFileReference(requestedPath)
    const exact = filesToSearch.find(file =>
      file.path === requestedPath || file.path === normalizedRequest
    )
    if (exact) return exact.path
    const suffixMatches = filesToSearch.filter(file =>
      file.path === requestedPath ||
      file.path === normalizedRequest ||
      file.path.endsWith(`/${requestedPath}`) ||
      file.path.endsWith(`/${normalizedRequest}`) ||
      file.name === requestedPath ||
      file.name === normalizedRequest
    )
    return suffixMatches[0]?.path || null
  }

  useEffect(() => {
    void refreshAll()
    setSelectedFilePath(null)
    setEditorPath(null)
    setEditorContent('')
    setEditorDirty(false)
    setEditorMode('session')
    setImagePreview(null)
    setPreviewNotice(null)
    setExpandedFolders(new Set())
    // refreshAll is intentionally keyed off session identity changes to avoid
    // resetting the editor on every render when its implementation changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetName, sessionId, userId])

  useEffect(() => {
    if (!refreshToken) return
    void refreshAll()
    // refreshToken is an explicit imperative refresh signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken])

  useEffect(() => {
    if (!contextMenu) return
    const close = () => setContextMenu(null)
    window.addEventListener('click', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [contextMenu])

  useEffect(() => {
    if (!fileContextMenu) return
    const close = () => setFileContextMenu(null)
    window.addEventListener('click', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [fileContextMenu])

  useEffect(() => {
    if (!openFilePath) return
    const sessionResolved = resolvePath(openFilePath, 'session')
    if (sessionResolved) {
      void openSessionFile(sessionResolved)
      return
    }
    const datasetResolved = resolvePath(openFilePath, 'dataset')
    if (datasetResolved) {
      void openDatasetFile(datasetResolved)
    }
    // File-open requests are driven by the incoming path + nonce and the latest
    // loaded file lists, not by the helper function identities.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFilePath, openFileNonce, sessionFiles, datasetFiles])

  const openSessionFile = async (path: string) => {
    if (!sessionId) return
    setSelectedFilePath(`session:${path}`)
    setEditorPath(path)
    setContextMenu(null)
    setImagePreview(null)
    setPreviewNotice(null)
    if (isImageFile(path)) {
      setEditorMode('session')
      setEditorContent('')
      setEditorDirty(false)
      const params = new URLSearchParams({ path })
      if (userId) params.set('user_id', userId)
      setImagePreview({
        src: `http://localhost:8000/api/session-files/${encodeURIComponent(sessionId)}/raw?${params.toString()}`,
        label: path,
      })
      return
    }
    setEditorLoading(true)
    setEditorMode('session')
    try {
      const params = new URLSearchParams({ path })
      if (userId) params.set('user_id', userId)
      const res = await fetch(`http://localhost:8000/api/session-files/${encodeURIComponent(sessionId)}/content?${params}`)
      if (!res.ok) throw new Error(`Failed to open file (${res.status})`)
      const data = await res.json()
      setEditorContent(data.content || '')
      setEditorDirty(false)
      setPreviewNotice(data.truncated ? `Preview only: loaded ${Math.min(data.size ?? 0, 200000).toLocaleString()} of ${(data.size ?? 0).toLocaleString()} bytes.` : null)
      setError(null)
      trackUserAction('open_session_file', { path, sessionId })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open file')
    } finally {
      setEditorLoading(false)
    }
  }

  const openDatasetFile = async (path: string) => {
    if (!datasetName) return
    setSelectedFilePath(`dataset:${path}`)
    setEditorPath(path)
    setContextMenu(null)
    setImagePreview(null)
    setPreviewNotice(null)
    if (isImageFile(path)) {
      setEditorMode('dataset')
      setEditorContent('')
      setEditorDirty(false)
      setImagePreview({
        src: `http://localhost:8000/api/dataset-files/${encodeURIComponent(datasetName)}/raw?path=${encodeURIComponent(path)}`,
        label: path,
      })
      return
    }
    setEditorLoading(true)
    setEditorMode('dataset')
    try {
      const params = new URLSearchParams({ path })
      const res = await fetch(`http://localhost:8000/api/dataset-files/${encodeURIComponent(datasetName)}/content?${params}`)
      if (!res.ok) throw new Error(`Failed to open dataset file (${res.status})`)
      const data = await res.json()
      setEditorContent(data.content || '')
      setEditorDirty(false)
      setPreviewNotice(data.truncated ? `Preview only: loaded ${Math.min(data.size ?? 0, 200000).toLocaleString()} of ${(data.size ?? 0).toLocaleString()} bytes.` : null)
      setError(null)
      trackUserAction('open_dataset_file', { path, datasetName })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open dataset file')
    } finally {
      setEditorLoading(false)
    }
  }

  const saveEditor = async () => {
    if (!sessionId || !editorPath || editorMode !== 'session') return
    setSaving(true)
    try {
      const res = await fetch(`http://localhost:8000/api/session-files/${encodeURIComponent(sessionId)}/content`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: editorPath,
          content: editorContent,
          user_id: userId || undefined,
        }),
      })
      if (!res.ok) throw new Error(`Failed to save file (${res.status})`)
      setEditorDirty(false)
      setError(null)
      trackUserAction('save_session_file', { path: editorPath, sessionId })
      await refreshSessionFiles()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save file')
    } finally {
      setSaving(false)
    }
  }

  const toggleFolder = (id: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const renderNodes = (nodes: FileNode[], source: 'session' | 'dataset', level = 0): React.ReactNode => {
    const selectedPrefix = `${source}:`
    return nodes.map(node => {
      const nodeKey = `${selectedPrefix}${node.id}`
      const isExpanded = expandedFolders.has(nodeKey)
      return (
        <div key={nodeKey}>
          <div
            className={`flex items-center gap-1.5 py-1 px-2 cursor-pointer hover:bg-indigo-50 text-xs transition-colors rounded ${
              selectedFilePath === `${selectedPrefix}${node.path}` ? 'bg-indigo-100 text-indigo-700 font-medium' : 'text-gray-600'
            }`}
            style={{ paddingLeft: `${level * 12 + 8}px` }}
            onClick={() => {
              if (node.type === 'folder') {
                toggleFolder(nodeKey)
                return
              }
              if (source === 'session') {
                void openSessionFile(node.path)
              } else {
                void openDatasetFile(node.path)
              }
            }}
            onContextMenu={(e) => {
              if (node.type !== 'file' || isImageFile(node.name)) return
              e.preventDefault()
              e.stopPropagation()
              setFileContextMenu({ x: e.clientX, y: e.clientY, fileName: node.name })
            }}
          >
            {node.type === 'folder' && (
              <span className="text-gray-400">
                {isExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
              </span>
            )}
            {getIcon(node)}
            <span className="truncate flex-1">{node.name}</span>
            {node.type === 'file' && (
              <span className="text-[9px] text-gray-400 uppercase">
                {source === 'session' && node.editable ? 'edit' : 'read'}
              </span>
            )}
          </div>
          {node.type === 'folder' && isExpanded && node.children && (
            <div>{renderNodes(node.children, source, level + 1)}</div>
          )}
        </div>
      )
    })
  }

  const selectedText = (() => {
    const view = editorRef.current?.view
    if (!view) return ''
    const main = view.state.selection.main
    return main.empty ? '' : view.state.sliceDoc(main.from, main.to)
  })()

  return (
    <div className="flex flex-col h-full overflow-hidden relative bg-white">
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-gray-500">Working Session</div>
          <div className="text-[10px] text-gray-400 truncate">{sessionId || 'No active session selected'}</div>
        </div>
        <button
          type="button"
          onClick={() => { void refreshAll() }}
          className="p-1.5 rounded border border-gray-200 text-gray-500 hover:bg-gray-50"
          title="Refresh file lists"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      <div className="px-3 py-2 border-b border-gray-100 text-[10px] text-gray-400">
        {files.length > 0 ? `${files.length} uploaded file${files.length === 1 ? '' : 's'}` : 'No uploaded files'}
      </div>

      <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between gap-3 text-[10px] text-gray-500">
        <span>{showHiddenFiles ? 'Showing all files' : 'Hiding internal files'}</span>
        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showHiddenFiles}
            onChange={(e) => setShowHiddenFiles(e.target.checked)}
            className="h-3 w-3 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span>Show hidden</span>
        </label>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-[220px_minmax(320px,1fr)]">
        <div className="min-h-0 border-r border-gray-200 overflow-y-auto overflow-x-hidden p-2">
          <div className="text-[10px] font-bold uppercase tracking-widest text-gray-400 px-2 pb-2">Session Files</div>
          {!sessionId ? (
            <div className="p-2 text-gray-400 text-xs italic">Run a dataset session to browse sandbox files.</div>
          ) : sessionTree.length > 0 ? (
            renderNodes(sessionTree, 'session')
          ) : (
            <div className="p-2 text-gray-400 text-xs italic">
              {hiddenSessionFiles.length > 0 && !showHiddenFiles
                ? `${hiddenSessionFiles.length} session file${hiddenSessionFiles.length === 1 ? '' : 's'} are currently hidden. Enable "Show hidden" to reveal them.`
                : 'No session files are available yet.'}
            </div>
          )}
          <div className="text-[10px] font-bold uppercase tracking-widest text-gray-400 px-2 pt-4 pb-2">Dataset Source Files</div>
          {!datasetName ? (
            <div className="p-2 text-gray-400 text-xs italic">Select a dataset to browse source files.</div>
          ) : datasetTree.length > 0 ? (
            renderNodes(datasetTree, 'dataset')
          ) : (
            <div className="p-2 text-gray-400 text-xs italic">
              {showHiddenFiles ? 'No dataset files are available.' : 'No visible dataset files matched the current filter.'}
            </div>
          )}
        </div>

        <div className="min-w-0 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-3 py-2 border-b border-gray-200 bg-gray-50">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-widest text-gray-500">Editor</div>
              <div className="text-xs font-mono text-gray-600 truncate">{editorPath || EDITABLE_HINT}</div>
            </div>
            <button
              type="button"
              onClick={() => { void saveEditor() }}
              disabled={editorMode !== 'session' || !editorPath || !editorDirty || saving || !!imagePreview}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-gray-200 text-xs text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Save size={12} />
              {editorMode === 'dataset' ? 'Read Only' : (saving ? 'Saving' : 'Save')}
            </button>
          </div>

          {error && <div className="px-3 py-2 text-xs text-red-600 border-b border-red-100 bg-red-50">{error}</div>}
          {previewNotice && <div className="px-3 py-2 text-xs text-amber-700 border-b border-amber-100 bg-amber-50">{previewNotice}</div>}

          <div className="flex-1 min-h-0 relative">
            {editorPath ? (
              editorLoading ? (
                <div className="h-full flex items-center justify-center text-sm text-gray-400">Opening file...</div>
              ) : imagePreview ? (
                <div className="h-full flex items-center justify-center bg-gray-50 p-4">
                  <img src={imagePreview.src} alt={imagePreview.label} className="max-w-full max-h-full object-contain rounded border border-gray-200 shadow-sm" />
                </div>
              ) : (
                <div
                  className="h-full"
                  onContextMenu={(e) => {
                    const view = editorRef.current?.view
                    if (!view) return
                    const main = view.state.selection.main
                    const selection = main.empty ? '' : view.state.sliceDoc(main.from, main.to).trim()
                    if (!selection) return
                    e.preventDefault()
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      selection,
                      filePath: editorPath || '',
                    })
                  }}
                >
                  <CodeMirror
                  ref={editorRef}
                  value={editorContent}
                  height="100%"
                  basicSetup={{
                    foldGutter: true,
                    dropCursor: true,
                    allowMultipleSelections: true,
                    indentOnInput: true,
                    bracketMatching: true,
                    closeBrackets: true,
                    autocompletion: true,
                    highlightSelectionMatches: true,
                  }}
                  editable={editorMode === 'session'}
                  readOnly={editorMode !== 'session'}
                  extensions={[EditorView.lineWrapping, ...extensionsForFile(editorPath || '')]}
                  onChange={(value) => {
                    if (editorMode !== 'session') return
                    setEditorContent(value)
                    setEditorDirty(true)
                  }}
                  theme="light"
                  className={`h-full text-[12px] ${editorMode === 'session' ? 'bg-white' : 'bg-slate-50'} [&_.cm-scroller]:overflow-auto [&_.cm-content]:break-words`}
                />
                </div>
              )
            ) : (
              <div className="h-full flex items-center justify-center px-6 text-center text-sm text-gray-400">
                {sessionId ? EDITABLE_HINT : 'Start or switch to a dataset session first.'}
              </div>
            )}

            {contextMenu && !imagePreview && (
              <div
                className="fixed z-[1000] w-52 overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-gray-200/80 backdrop-blur-sm"
                style={{ left: contextMenu.x, top: contextMenu.y }}
              >
                <button
                  type="button"
                  className="flex w-full items-center gap-2.5 px-3 py-3 text-left text-xs text-gray-700 transition-colors hover:bg-gray-50"
                  onClick={() => {
                    trackUserAction('ask_session_selection', { mode: 'help_me_verify', file: contextMenu.filePath })
                    onPrefillWithRef?.(`Help me verify `, contextMenu.filePath, contextMenu.selection)
                    setContextMenu(null)
                  }}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                    <ShieldCheck size={14} />
                  </span>
                  <span>
                    Help me verify
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="px-3 py-2 border-t border-gray-200 text-[10px] text-gray-400 truncate">
            {imagePreview
              ? `Previewing image: ${imagePreview.label}`
              : editorMode === 'dataset'
                ? READONLY_HINT
                : selectedText
                  ? `Selected ${selectedText.length} chars.`
                  : ''}
          </div>
        </div>
      </div>

      {imagePreview && (
        <button
          type="button"
          onClick={() => setImagePreview(null)}
          className="absolute top-16 right-4 inline-flex items-center gap-1 rounded border border-gray-200 bg-white px-2 py-1 text-xs text-gray-600 shadow-sm hover:bg-gray-50"
        >
          <X size={12} />
          Close Preview
        </button>
      )}

      {fileContextMenu && (
        <div className="fixed z-[1000] w-52 overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-gray-200/80 backdrop-blur-sm"
          style={{ left: fileContextMenu.x, top: fileContextMenu.y }}>
          <button onClick={() => { onPrefillAction?.(`Help me verify `); setFileContextMenu(null) }}
            className="flex w-full items-center gap-2.5 px-3 py-3 text-left text-xs text-gray-700 hover:bg-gray-50">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><ShieldCheck size={14} /></span>
            <span>Help me verify</span>
          </button>
        </div>
      )}
    </div>
  )
}
