import React from 'react'
import { Activity, Box, Terminal, Lightbulb, ChevronRight } from 'lucide-react'
import { TreeSummary, TreeSummaryNode } from '../types'
import { TreeNode } from './StepAnalysisCard'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TYPE_ICONS: Record<string, any> = {
  default: Activity,
  run: Box,
  tool: Terminal,
  llm: Lightbulb,
}

const StatusTag = ({ status }: { status: string }) => {
  const colors: Record<string, string> = {
    success: "bg-green-50 text-green-700 border-green-200",
    error: "bg-red-50 text-red-700 border-red-200",
    running: "bg-blue-50 text-blue-700 border-blue-200",
  }
  return (
    <span className={`px-1.5 py-0.5 rounded border text-[10px] uppercase font-bold tracking-wider ${colors[status] || colors.success}`}>
      {status}
    </span>
  )
}

const renderNodes = (nodes: TreeSummaryNode[]): React.ReactNode => {
  return nodes.map((node) => {
    const Icon = TYPE_ICONS[node.type || 'default'] || Activity
    const label = node.type_label ? `${node.label} (${node.type_label})` : node.label
    const latency = node.duration_s != null ? `${node.duration_s}s` : undefined
    const tokens = node.tokens != null ? String(node.tokens) : undefined

    const hasChildren = node.children && node.children.length > 0

    return (
      <TreeNode
        key={node.id}
        label={label}
        type={node.type || 'default'}
        icon={hasChildren ? Icon : ChevronRight}
        latency={latency}
        tokens={tokens}
        details={node.details ? <div className="whitespace-pre-wrap">{node.details}</div> : undefined}
      >
        {hasChildren ? renderNodes(node.children!) : undefined}
      </TreeNode>
    )
  })
}

export default function AgentTraceTree({ data }: { data: TreeSummary }) {
  return (
    <div className="bg-white text-gray-700 p-4 rounded-lg font-mono text-xs border border-gray-200 shadow-sm overflow-hidden min-h-[100px]">
      <div className="-ml-3">
        <TreeNode
          label={data.agent_name}
          type="run"
          icon={Box}
          meta={<StatusTag status={data.status} />}
          latency={data.duration_s != null ? `${data.duration_s}s` : undefined}
          tokens={data.total_tokens != null ? String(data.total_tokens) : undefined}
          details={
            <div className="space-y-1">
              <div><span className="text-gray-400">Status:</span> {data.status}</div>
              <div><span className="text-gray-400">Tokens:</span> {data.total_tokens}</div>
              <div><span className="text-gray-400">Duration:</span> {data.duration_s}s</div>
            </div>
          }
        >
          {renderNodes(data.nodes)}
        </TreeNode>
      </div>
    </div>
  )
}
