import { useState } from 'react'
import { RotateCcw } from 'lucide-react'

type BlockTone = 'blue' | 'purple' | 'rose' | 'slate'

type BehaviorBlock = {
  id: string
  width: string
  tone: BlockTone
}

type ParticipantRow = {
  id: string
  label: string
  blocks: BehaviorBlock[]
}

type ToneStyle = {
  backgroundColor: string
  borderColor: string
}

const INITIAL_ROWS: ParticipantRow[] = [
  {
    id: 'p1',
    label: 'P1',
    blocks: [
      { id: 'p1-copy-paste', width: '160px', tone: 'blue' },
      { id: 'p1-agent-response', width: '260px', tone: 'purple' },
      { id: 'p1-xxx', width: '120px', tone: 'slate' },
    ],
  },
  {
    id: 'p2',
    label: 'P2',
    blocks: [
      { id: 'p2-first-prompt', width: '220px', tone: 'rose' },
      { id: 'p2-agent-response', width: '260px', tone: 'purple' },
      { id: 'p2-xxx', width: '120px', tone: 'slate' },
    ],
  },
]

const TONE_ORDER: BlockTone[] = ['blue', 'purple', 'rose', 'slate']

const TONE_STYLES: Record<BlockTone, ToneStyle> = {
  blue: { backgroundColor: '#b8d7e6', borderColor: '#7ca9c0' },
  purple: { backgroundColor: '#dac7f5', borderColor: '#b095db' },
  rose: { backgroundColor: '#f3c0b7', borderColor: '#db9487' },
  slate: { backgroundColor: '#d4d7dc', borderColor: '#808892' },
}

const TIME_TICKS = ['0', '10', '20', '30', '40', '50']

function nextTone(current: BlockTone): BlockTone {
  const index = TONE_ORDER.indexOf(current)
  return TONE_ORDER[(index + 1) % TONE_ORDER.length]
}

export default function BehaviorInteractionMockup() {
  const [rows, setRows] = useState<ParticipantRow[]>(INITIAL_ROWS)

  return (
    <div className="w-full rounded-[28px] border-2 border-[#d7dee8] bg-white p-5 text-left shadow-[0_18px_50px_rgba(109,128,150,0.12)]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e8edf3] pb-4">
        <div>
          <div className="text-[11px] font-black uppercase tracking-[0.22em] text-[#6c7d90]">Behavior Interaction View</div>
          <h3 className="mt-2 text-[28px] font-black tracking-[-0.04em] text-[#223042]">Participant Behavior Strips</h3>
          <p className="mt-2 max-w-[760px] text-[13px] leading-6 text-[#5d6d7f]">
            Each participant is one row. Blocks run left to right. Click any block to cycle its color.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRows(INITIAL_ROWS)}
          className="inline-flex items-center gap-2 rounded-full border border-[#d6dde8] bg-[#f7f9fc] px-3 py-2 text-[12px] font-semibold text-[#46576b] transition-colors hover:bg-[#eef3f8]"
        >
          <RotateCcw size={14} />
          Reset
        </button>
      </div>

      <div className="mt-5 rounded-[24px] border border-[#dce4ee] bg-[#fbfdff] p-5">
        <div className="mb-6 grid grid-cols-[72px_1fr] items-end gap-4">
          <div />
          <div className="relative">
            <div className="absolute left-0 right-0 top-[6px] border-t border-dashed border-[#d5dee8]" />
            <div className="grid grid-cols-6 items-start">
              {TIME_TICKS.map((tick) => (
                <div key={tick} className="relative text-center">
                  <div className="mx-auto h-3 w-px bg-[#b8c5d4]" />
                  <div className="mt-1 text-[11px] font-bold text-[#7c8da2]">{tick}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          {rows.map((row) => (
            <div key={row.id} className="grid grid-cols-[72px_1fr] items-center gap-4">
              <div className="text-[26px] font-black tracking-[-0.05em] text-[#223042]">{row.label}</div>
              <div className="flex flex-wrap items-center gap-3 rounded-[18px] border border-[#dde5ef] bg-white px-4 py-4">
                {row.blocks.map((block) => (
                  <button
                    key={block.id}
                    type="button"
                    onClick={() => {
                      setRows(prev => prev.map((currentRow) => {
                        if (currentRow.id !== row.id) return currentRow
                        return {
                          ...currentRow,
                          blocks: currentRow.blocks.map((currentBlock) => (
                            currentBlock.id === block.id
                              ? { ...currentBlock, tone: nextTone(currentBlock.tone) }
                              : currentBlock
                          )),
                        }
                      }))
                    }}
                    className="appearance-none h-[52px] rounded-[14px] border shadow-sm transition-transform hover:scale-[1.02]"
                    style={{
                      width: block.width,
                      ...TONE_STYLES[block.tone],
                    }}
                    aria-label={`${row.label} block ${block.id}`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 grid gap-2 rounded-[20px] border border-[#dce5ef] bg-white p-4 md:grid-cols-4">
          {TONE_ORDER.map((tone) => (
            <div key={tone} className="flex items-center gap-3 rounded-xl border border-[#edf2f7] bg-[#fbfdff] px-3 py-2">
              <div className="h-6 w-6 rounded-[8px] border" style={TONE_STYLES[tone]} />
              <span className="text-[12px] font-semibold capitalize text-[#33455a]">{tone}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
