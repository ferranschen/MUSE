import { useState } from 'react'
import { BarChart2, TrendingUp, Share2, Maximize2 } from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, ScatterChart, Scatter, ZAxis, Cell
} from 'recharts'

// --- Mock Data ---

const DISTRIBUTION_DATA = [
  { name: '0-10', count: 15 },
  { name: '10-20', count: 35 },
  { name: '20-30', count: 45 },
  { name: '30-40', count: 30 },
  { name: '40-50', count: 20 },
  { name: '50-60', count: 10 },
  { name: '60+', count: 5 },
]

const TRENDS_DATA = [
  { time: '09:00', value: 30 },
  { time: '10:00', value: 45 },
  { time: '11:00', value: 38 },
  { time: '12:00', value: 65 },
  { time: '13:00', value: 72 },
  { time: '14:00', value: 58 },
  { time: '15:00', value: 85 },
]

const CORRELATION_DATA = [
  { x: 10, y: 20, z: 200 },
  { x: 25, y: 40, z: 150 },
  { x: 40, y: 15, z: 400 },
  { x: 55, y: 80, z: 300 },
  { x: 70, y: 45, z: 250 },
  { x: 85, y: 60, z: 350 },
  { x: 90, y: 90, z: 100 },
]

type TabType = 'distribution' | 'trends' | 'correlation'

export default function DataPlots() {
  const [activeTab, setActiveTab] = useState<TabType>('distribution')

  const renderChart = () => {
    switch (activeTab) {
      case 'distribution':
        return (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={DISTRIBUTION_DATA} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="name" fontSize={10} tickLine={false} axisLine={false} />
              <YAxis fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                cursor={{ fill: '#f8fafc' }}
              />
              <Bar dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )
      case 'trends':
        return (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={TRENDS_DATA} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="time" fontSize={10} tickLine={false} axisLine={false} />
              <YAxis fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              />
              <Line type="monotone" dataKey="value" stroke="#8b5cf6" strokeWidth={2} dot={{ fill: '#8b5cf6', strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        )
      case 'correlation':
        return (
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis type="number" dataKey="x" fontSize={10} tickLine={false} axisLine={false} />
              <YAxis type="number" dataKey="y" fontSize={10} tickLine={false} axisLine={false} />
              <ZAxis type="number" dataKey="z" range={[50, 400]} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                cursor={{ strokeDasharray: '3 3' }}
              />
              <Scatter name="Data Point" data={CORRELATION_DATA} fill="#f43f5e">
                {CORRELATION_DATA.map((_entry, index) => (
                  <Cell key={`cell-${index}`} fill={['#6366f1', '#8b5cf6', '#f43f5e', '#ec4899', '#f97316'][index % 5]} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        )
    }
  }

  return (
    <div className="flex flex-col h-full bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      {/* Header with Tabs */}
      <div className="bg-gray-50 border-b border-gray-200 flex flex-col">
        <div className="px-4 py-3 flex items-center justify-between border-b border-gray-100">
          <h2 className="text-sm font-bold text-gray-800 uppercase tracking-wider leading-none">ANALYTICS DASHBOARD</h2>
          <div className="flex gap-1">
            <button className="p-1 text-gray-400 hover:text-indigo-600 transition-colors">
              <Maximize2 size={12} />
            </button>
          </div>
        </div>

        <div className="flex p-1.5 gap-1.5 bg-gray-100/50">
          <TabButton
            active={activeTab === 'distribution'}
            onClick={() => setActiveTab('distribution')}
            icon={<BarChart2 size={14} />}
            label="DIST."
          />
          <TabButton
            active={activeTab === 'trends'}
            onClick={() => setActiveTab('trends')}
            icon={<TrendingUp size={14} />}
            label="TRENDS"
          />
          <TabButton
            active={activeTab === 'correlation'}
            onClick={() => setActiveTab('correlation')}
            icon={<Share2 size={14} />}
            label="CORR."
          />
        </div>
      </div>

      {/* Plot Content */}
      <div className="flex-1 p-4 bg-white min-h-0 relative">
        <div className="absolute inset-4">
          {renderChart()}
        </div>
      </div>

      {/* Footer Info */}
      <div className="px-4 py-2 bg-gray-50/50 border-t border-gray-100 flex justify-between items-center text-[10px] text-gray-400 font-bold uppercase tracking-wider">
        <span>LAST UPDATED: JUST NOW</span>
        <span className="flex items-center gap-1.5">
          <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></div> LIVE STREAM
        </span>
      </div>
    </div>
  )
}

function TabButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md transition-all text-xs font-semibold
        ${active
          ? 'bg-white text-indigo-600 shadow-sm ring-1 ring-gray-200'
          : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'
        }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}
