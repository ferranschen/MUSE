import { RefObject } from 'react'

interface LogEntry {
  timestamp: string
  message: string
  type: 'info' | 'success' | 'error' | 'agent'
}

interface SystemLogsProps {
  logs: LogEntry[]
  logsEndRef: RefObject<HTMLDivElement>
  onClear: () => void
}

export default function SystemLogs({ logs, logsEndRef, onClear }: SystemLogsProps) {
  const getLogColor = (type: LogEntry['type']) => {
    switch (type) {
      case 'success':
        return 'text-green-600'
      case 'error':
        return 'text-red-600'
      case 'agent':
        return 'text-blue-600'
      default:
        return 'text-gray-700'
    }
  }

  return (
    <div className="flex-1 flex flex-col bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden">
      <div className="px-6 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900">System Logs</h2>
        <button
          onClick={onClear}
          className="p-1 hover:bg-gray-200 rounded text-gray-500 hover:text-red-500 transition-colors"
          title="Clear Logs"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      </div>

      {/* Log Display */}
      <div className="flex-1 overflow-y-auto p-4 space-y-1 font-mono text-sm bg-gray-50/50">
        {logs.length === 0 ? (
          <div className="text-gray-400 text-center py-8">
            No logs yet...
          </div>
        ) : (
          logs.map((log, index) => (
            <div key={index} className="flex gap-3 hover:bg-gray-100 px-2 py-1 rounded">
              <span className="text-gray-500 shrink-0 text-xs">{log.timestamp}</span>
              <span className={`${getLogColor(log.type)} text-xs`}>{log.message}</span>
            </div>
          ))
        )}
        <div ref={logsEndRef} />
      </div>
    </div>
  )
}

export type { LogEntry }
