import { X, MessageSquare, Zap, BookOpen, Layers } from 'lucide-react'

interface Reference {
  id: string
  label: string
  stepIndex: number
}

interface QAPair {
  question: string
  answer: string
  references: Reference[]
}

interface LLMResponseDrawerProps {
  isOpen: boolean
  onClose: () => void
  onReferenceClick: (stepIndex: number) => void
}

const MOCK_QA: QAPair[] = [
  {
    question: "What are the primary challenges in cleaning this dataset?",
    answer: "The dataset exhibits significant sparsity in the 'segment' related columns. Our initial analysis shows a 12% null ratio which requires specialized imputation or exclusion strategies. Additionally, we've identified several outliers in the 'income' field that could skew downstream correlations.",
    references: [
      { id: 'ref-1', label: 'Refining Dataset Quality', stepIndex: 0 },
      { id: 'ref-2', label: 'Normalizing Features', stepIndex: 3 }
    ]
  },
  {
    question: "How are the variables correlated in our exploration phase?",
    answer: "During the pattern identification phase, we discovered a strong pearson correlation (0.84) between 'Annual income' and 'Education level'. This insight was further verified by cross-referencing demographic segments, where age also showed a secondary but distinct relationship with spending patterns.",
    references: [
      { id: 'ref-3', label: 'Identifying Key Patterns', stepIndex: 1 },
      { id: 'ref-4', label: 'Correlating Variables', stepIndex: 4 }
    ]
  },
  {
    question: "What visual insights were synthesized in the final report?",
    answer: "The visual synthesis phase produced high-dimensional scatter plots showing clear customer clusters. These clusters represent the foundation of our predictive model, highlighting that high-income, younger demographics are the most active segment in the current dataset profile.",
    references: [
      { id: 'ref-5', label: 'Synthesizing Visual Insights', stepIndex: 2 },
      { id: 'ref-6', label: 'Generating Final Report', stepIndex: 5 }
    ]
  }
]

export default function LLMResponseDrawer({ isOpen, onClose, onReferenceClick }: LLMResponseDrawerProps) {
  return (
    <>
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-black/20 backdrop-blur-sm transition-opacity z-40 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        onClick={onClose}
      />

      {/* Drawer */}
      <div
        className={`fixed top-4 right-4 bottom-4 w-[450px] bg-white shadow-2xl z-50 transform transition-transform duration-300 ease-in-out border border-gray-200 rounded-2xl ${isOpen ? 'translate-x-0' : 'translate-x-[calc(100%+2rem)]'}`}
      >
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between bg-white">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-200">
                <MessageSquare size={20} />
              </div>
              <div>
                <h2 className="text-lg font-bold text-gray-900 leading-tight">LLM Insights</h2>
                <p className="text-xs text-indigo-600 font-medium tracking-wide flex items-center gap-1">
                  <Zap size={10} className="fill-current" /> DATA PROCESSING ANALYSIS
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white rounded-lg text-gray-400 hover:text-gray-600 transition-colors shadow-sm"
            >
              <X size={20} />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto px-6 py-6 space-y-8 scroll-smooth">
            {MOCK_QA.map((qa, idx) => (
              <div key={idx} className="group">
                <div className="flex items-start gap-3 mb-3">
                  <div className="mt-1 w-1.5 h-1.5 rounded-full bg-indigo-400 group-hover:scale-125 transition-transform" />
                  <h3 className="text-sm font-bold text-gray-800 leading-snug group-hover:text-indigo-900 transition-colors">
                    {qa.question}
                  </h3>
                </div>

                <div className="pl-4.5 border-l-2 border-indigo-50 ml-0.5 space-y-4">
                  <p className="text-sm text-gray-600 leading-relaxed font-light pl-4">
                    {qa.answer}
                  </p>

                  <div className="flex flex-wrap gap-2 pl-4">
                    {qa.references.map((ref) => (
                      <button
                        key={ref.id}
                        onClick={() => onReferenceClick(ref.stepIndex)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-full text-[11px] font-bold text-gray-500 hover:border-indigo-300 hover:text-indigo-600 hover:bg-indigo-50/30 transition-all shadow-sm group/ref"
                      >
                        <Layers size={12} className="text-gray-400 group-hover/ref:text-indigo-500" />
                        {ref.label}
                        <div className="w-4 h-4 bg-gray-100 rounded flex items-center justify-center text-[9px] text-gray-400 group-hover/ref:bg-indigo-100 group-hover/ref:text-indigo-600 ml-1">
                          ↳
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="p-6 border-t border-gray-50 bg-white">
            <div className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-100 shadow-sm">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 flex items-center justify-center text-indigo-600">
                <BookOpen size={16} />
              </div>
              <p className="text-xs text-gray-500 leading-tight">
                Click on the reference tags to focus specific steps in the processing pipeline.
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
