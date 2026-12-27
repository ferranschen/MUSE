import React from 'react'
import { trackUserAction } from '../utils/userActionTracker'

export type GranularityLevel = 1 | 2 | 3 | 4 | 5

interface GranularitySliderProps {
  level: number
  onLevelChange?: (level: GranularityLevel, e: React.MouseEvent | React.ChangeEvent) => void
  disabled?: boolean
  className?: string
  size?: 'sm' | 'md'
  context?: string
}

export const GranularitySlider = ({
  level,
  onLevelChange,
  disabled = false,
  className = "",
  size = 'md',
  context = 'unknown'
}: GranularitySliderProps) => {

  const handleDecrement = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (level > 1 && onLevelChange) {
      trackUserAction('adjust_slider', { context, from: level, to: level - 1, method: 'decrement' })
      onLevelChange((level - 1) as GranularityLevel, e)
    }
  }

  const handleIncrement = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (level < 5 && onLevelChange) {
      trackUserAction('adjust_slider', { context, from: level, to: level + 1, method: 'increment' })
      onLevelChange((level + 1) as GranularityLevel, e)
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation()
    if (onLevelChange) {
      const newLevel = parseInt(e.target.value) as GranularityLevel
      trackUserAction('adjust_slider', { context, from: level, to: newLevel, method: 'drag' })
      onLevelChange(newLevel, e)
    }
  }

  return (
    <div
      className={`flex items-center gap-2 px-1 py-0.5 rounded-xl border transition-all group select-none ${className}`}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Decrement Button */}
      <button
        onClick={handleDecrement}
        disabled={disabled || level <= 1}
        className={`flex items-center justify-center rounded-lg text-gray-500 hover:bg-black/5 hover:shadow-sm transition-all ${size === 'sm' ? 'w-5 h-5' : 'w-6 h-6'
          } ${level <= 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        -
      </button>

      <div className={`flex-1 flex flex-col items-center gap-0.5 ${size === 'sm' ? 'min-w-[70px]' : 'min-w-[80px]'}`}>
        <div className="w-full relative h-3 flex items-center px-1">
          {/* Track Background */}
          <div className="absolute w-full h-[3px] bg-gray-200/80 left-0 right-0 top-1/2 -translate-y-1/2 rounded-full" />

          {/* Filled Track */}
          <div
            className="absolute h-[3px] bg-indigo-500 left-0 top-1/2 -translate-y-1/2 rounded-l-full transition-all duration-300"
            style={{ width: `${((level - 1) / 4) * 100}%` }}
          />

          {/* Functional Slider */}
          <input
            type="range"
            min="1"
            max="5"
            step="1"
            value={level}
            onChange={handleChange}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
            disabled={disabled}
          />

          {/* Visual Thumb */}
          <div
            className={`absolute top-1/2 -translate-y-1/2 bg-white rounded-full shadow-md border border-gray-100 pointer-events-none transition-all duration-300 ${size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3'
              }`}
            style={{
              left: `${((level - 1) / 4) * 100}%`,
              transform: `translate(-50%, -50%)`
            }}
          />
        </div>

        {/* Labels */}
        <div className="w-full flex justify-between text-[8px] font-bold text-gray-400 mt-1 relative h-3">
          {[1, 2, 3, 4, 5].map((l) => (
            <span
              key={l}
              className={`absolute transform -translate-x-1/2 transition-colors duration-200 ${l === level ? 'text-indigo-600' : 'text-gray-300'}`}
              style={{ left: `${((l - 1) / 4) * 100}%` }}
            >
              L{l}
            </span>
          ))}
        </div>
      </div>

      {/* Increment Button */}
      <button
        onClick={handleIncrement}
        disabled={disabled || level >= 5}
        className={`flex items-center justify-center rounded-lg text-gray-500 hover:bg-black/5 hover:shadow-sm transition-all ${size === 'sm' ? 'w-5 h-5' : 'w-6 h-6'
          } ${level >= 5 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        +
      </button>
    </div>
  )
}
