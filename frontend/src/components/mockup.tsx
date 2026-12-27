import { AlertTriangle, Download, File as FileIcon, ShieldCheck } from 'lucide-react'

type PlainChatReplyMockupProps = {
  title: string
  replyTitle: string
  replyBody: string
  relevantFile: string
  onReplyTitleChange: (value: string) => void
  onReplyBodyChange: (value: string) => void
  onRelevantFileChange: (value: string) => void
  captureRef: React.RefObject<HTMLDivElement | null>
  onCapture: () => void
}

export function PlainChatReplyMockup({
  title,
  replyTitle,
  replyBody,
  relevantFile,
  onReplyTitleChange,
  onReplyBodyChange,
  onRelevantFileChange,
  captureRef,
  onCapture,
}: PlainChatReplyMockupProps) {
  const hasReplyTitle = replyTitle.trim().length > 0
  const hasReplyBody = replyBody.trim().length > 0
  const hasRelevantFile = relevantFile.trim().length > 0

  return (
    <div className="flex flex-col gap-2 relative mx-auto w-[620px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup11">
      <div className="flex items-center justify-between mb-2">
        <div className="text-gray-800 font-bold italic text-xl text-center flex-1">{title}</div>
        <button
          onClick={onCapture}
          className="opacity-0 group-hover/mockup11:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
        >
          <Download size={14} /> Capture
        </button>
      </div>
      <div className="grid gap-4 mb-4 px-2 py-1">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Reply title</span>
          <input
            type="text"
            value={replyTitle}
            onChange={(e) => onReplyTitleChange(e.target.value)}
            className="w-full bg-transparent px-0 py-1 text-sm text-gray-800 border-0 border-b border-gray-200 focus:border-indigo-300 focus:outline-none focus:ring-0"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Reply body</span>
          <textarea
            value={replyBody}
            onChange={(e) => onReplyBodyChange(e.target.value)}
            rows={3}
            className="w-full resize-none bg-transparent px-0 py-1 text-sm text-gray-800 border-0 border-b border-gray-200 focus:border-indigo-300 focus:outline-none focus:ring-0"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Relevant file</span>
          <input
            type="text"
            value={relevantFile}
            onChange={(e) => onRelevantFileChange(e.target.value)}
            className="w-full bg-transparent px-0 py-1 text-sm text-gray-800 border-0 border-b border-gray-200 focus:border-indigo-300 focus:outline-none focus:ring-0"
          />
        </label>
      </div>
      <div ref={captureRef as React.RefObject<HTMLDivElement>} className="w-full p-[2px]">
        <div className="h-[420px] overflow-y-auto rounded-[28px] border border-gray-200 bg-slate-50 px-8 py-10">
          <div className="mx-auto max-w-[620px] min-h-full">
            <div className="px-2 py-2 text-gray-900">
              {hasReplyTitle && (
                <div className="mb-4 flex items-center gap-2 text-amber-700">
                  <AlertTriangle size={22} />
                  <span className="text-[18px] font-bold">{replyTitle}</span>
                </div>
              )}
              {hasReplyBody && (
                <p className="text-[16px] font-semibold leading-8 text-gray-700">
                  {replyBody}
                </p>
              )}
              {hasRelevantFile && (
                <div className={`${hasReplyBody || hasReplyTitle ? 'mt-6' : ''} px-0 py-0`}>
                  <div className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-gray-500">
                    Relevant Files
                  </div>
                  <div className="inline-flex items-center gap-2 text-sm font-medium text-gray-700">
                    <FileIcon size={12} className="text-gray-500" />
                    <span>{relevantFile}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type ReviseChatPromptMockupProps = {
  stepTitle: string
  warningMessage: string
  assistantQuestion: string
  reviseOptionsDraft: string
  reviseOptions: string[]
  customPlan: string
  onStepTitleChange: (value: string) => void
  onWarningMessageChange: (value: string) => void
  onAssistantQuestionChange: (value: string) => void
  onReviseOptionsChange: (value: string) => void
  onCustomPlanChange: (value: string) => void
  captureRef: React.RefObject<HTMLDivElement | null>
  onCapture: () => void
}

export function ReviseChatPromptMockup({
  stepTitle,
  warningMessage,
  assistantQuestion,
  reviseOptionsDraft,
  reviseOptions,
  customPlan,
  onStepTitleChange,
  onWarningMessageChange,
  onAssistantQuestionChange,
  onReviseOptionsChange,
  onCustomPlanChange,
  captureRef,
  onCapture,
}: ReviseChatPromptMockupProps) {
  return (
    <div className="flex flex-col gap-2 relative mx-auto w-[460px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup9">
      <div className="flex items-center justify-between mb-2">
        <div className="text-gray-800 font-bold italic text-xl text-center flex-1">Revise Chat Prompt</div>
        <button
          onClick={onCapture}
          className="opacity-0 group-hover/mockup9:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
        >
          <Download size={14} /> Capture
        </button>
      </div>
      <div className="grid gap-3 mb-3">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Step title</span>
          <input
            type="text"
            value={stepTitle}
            onChange={(e) => onStepTitleChange(e.target.value)}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-800 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Warning message</span>
          <textarea
            value={warningMessage}
            onChange={(e) => onWarningMessageChange(e.target.value)}
            className="min-h-[76px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Assistant question</span>
          <input
            type="text"
            value={assistantQuestion}
            onChange={(e) => onAssistantQuestionChange(e.target.value)}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Suggested revise options</span>
          <textarea
            value={reviseOptionsDraft}
            onChange={(e) => onReviseOptionsChange(e.target.value)}
            className="min-h-[90px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
            placeholder="Use Enter for line breaks inside one option. Use a blank line to start the next option."
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Custom revise input</span>
          <textarea
            value={customPlan}
            onChange={(e) => onCustomPlanChange(e.target.value)}
            className="min-h-[76px] w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-100"
          />
        </label>
      </div>
      <div className="p-[2px]">
        <div className="rounded-2xl border border-gray-200 bg-[#f8fafc] p-4">
          <div ref={captureRef as React.RefObject<HTMLDivElement>} className="rounded-lg border border-gray-200 bg-white px-4 py-3 text-gray-900">
            <div className="space-y-3">
              <div className="text-sm text-gray-700">
                <span className="font-medium text-gray-900">Revise:</span>{' '}
                <span className="font-mono text-indigo-700 text-xs bg-indigo-50 px-1.5 py-0.5 rounded">
                  {stepTitle}
                </span>
              </div>
              <div className="text-sm text-gray-700">{assistantQuestion}</div>
            </div>
            <div className="mt-4 pt-3 border-t border-gray-100">
              <div className="text-xs text-gray-500 font-medium uppercase tracking-wide mb-2">A Few Ways to Revise</div>
              <div className="flex flex-col gap-2">
                {reviseOptions.map((option, index) => (
                  <button
                    key={`revise-chat-option-${index}`}
                    className="w-full text-left px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 text-sm transition-colors flex justify-between items-center"
                  >
                    <span>{option}</span>
                  </button>
                ))}
                <div className="min-h-[48px] rounded-lg border border-dashed border-gray-300 bg-white px-3 py-2 text-sm text-gray-600">
                  {customPlan || <span className="text-gray-400">Type your own revision plan...</span>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type VerifyContextMenuMockupProps = {
  title: string
  fileName: string
  selectedText: string
  onFileNameChange: (value: string) => void
  onSelectedTextChange: (value: string) => void
  captureRef: React.RefObject<HTMLDivElement | null>
  onCapture: () => void
}

export function VerifyContextMenuMockup({
  title,
  fileName,
  selectedText,
  onFileNameChange,
  onSelectedTextChange,
  captureRef,
  onCapture,
}: VerifyContextMenuMockupProps) {
  return (
    <div className="flex flex-col gap-2 relative mx-auto w-[620px] min-w-[320px] max-w-full resize-x overflow-auto pb-6 pl-4 pr-6 pt-4 border border-dashed border-gray-200 rounded-xl bg-white group/mockup12">
      <div className="flex items-center justify-between mb-2">
        <div className="text-gray-800 font-bold italic text-xl text-center flex-1">{title}</div>
        <button
          onClick={onCapture}
          className="opacity-0 group-hover/mockup12:opacity-100 transition-opacity flex items-center gap-1.5 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-2.5 py-1.5 rounded-md border border-indigo-200"
        >
          <Download size={14} /> Capture
        </button>
      </div>
      <div className="grid gap-4 mb-4 px-2 py-1">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">File name</span>
          <input
            type="text"
            value={fileName}
            onChange={(e) => onFileNameChange(e.target.value)}
            className="w-full bg-transparent px-0 py-1 text-sm text-gray-800 border-0 border-b border-gray-200 focus:border-indigo-300 focus:outline-none focus:ring-0"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Selected text</span>
          <textarea
            value={selectedText}
            onChange={(e) => onSelectedTextChange(e.target.value)}
            rows={4}
            className="w-full resize-none bg-transparent px-0 py-1 text-sm text-gray-800 border-0 border-b border-gray-200 focus:border-indigo-300 focus:outline-none focus:ring-0"
          />
        </label>
      </div>
      <div className="w-full p-[2px]">
        <div className="rounded-[28px] border border-gray-200 bg-slate-50 px-8 py-10">
          <div className="mx-auto max-w-[620px]">
            <div className="flex min-h-[220px] items-center justify-center">
              <div ref={captureRef as React.RefObject<HTMLDivElement>} className="w-52 overflow-hidden rounded-2xl border border-gray-200 bg-white">
                <button
                  type="button"
                  className="flex w-full items-center gap-2.5 px-3 py-3 text-left text-xs text-gray-700 transition-colors hover:bg-gray-50"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <ShieldCheck size={14} />
                  </span>
                  <span>Help me verify</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
