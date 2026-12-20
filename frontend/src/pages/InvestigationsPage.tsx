import { useEffect, useState } from 'react'
import { AlertTriangle, Bot, CheckCircle2, ExternalLink, FileSearch, HelpCircle, Lightbulb, Sparkles } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, SentimentBadge, formatTime } from '../components/Badges'
import type { Investigation } from '../types'

interface Props {
  investigations: Investigation[]
  replayMode: boolean
  onRefreshAll: () => void
  onToast: (msg: string, type?: 'success' | 'error') => void
}

const SYMBOLS = [
  'HDFCBANK', 'TCS', 'RELIANCE', 'INFY', 'ICICIBANK', 'SBIN',
  'BHARTIARTL', 'ITC', 'LT', 'TATAMOTORS', 'SUNPHARMA', 'WIPRO',
  'AXISBANK', 'MARUTI', 'HCLTECH', 'ADANIENT',
]

export function InvestigationsPage({ investigations, replayMode, onRefreshAll, onToast }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(investigations[0]?.id || null)
  const [manualSymbol, setManualSymbol] = useState('HDFCBANK')
  const [manualQ, setManualQ] = useState('')
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (!selectedId || !investigations.some((i) => i.id === selectedId)) {
      setSelectedId(investigations[0]?.id || null)
    }
  }, [investigations, selectedId])

  const selected = investigations.find((i) => i.id === selectedId) || null

  const handleRun = async () => {
    setRunning(true)
    try {
      const inv = await api.runInvestigation(manualSymbol, replayMode, manualQ || undefined)
      onToast(`7-Agent investigation completed for ${manualSymbol}.`)
      onRefreshAll()
      setSelectedId(inv.id)
      setManualQ('')
    } catch (e: any) {
      onToast(e.message || 'Investigation failed', 'error')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Manual Launcher */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-end gap-3">
        <div className="flex-1">
          <h2 className="text-base font-semibold text-white flex items-center gap-2 mb-1">
            <FileSearch className="h-5 w-5 text-violetx-400" />
            AI Market Investigation Engine (7-Agent Orchestrator)
          </h2>
          <p className="text-xs text-slate-400">
            Coordinates Market, Anomaly, News, Economic, Cybersecurity, Business, and Orchestrator agents. Strictly separates verified facts from hypotheses.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Symbol</label>
            <select
              value={manualSymbol}
              onChange={(e) => setManualSymbol(e.target.value)}
              className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white focus:outline-none focus:border-electric-500"
            >
              {SYMBOLS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">Optional Focus Question</label>
            <input
              value={manualQ}
              onChange={(e) => setManualQ(e.target.value)}
              placeholder="e.g. Check cyber risks & macro..."
              className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white w-56 focus:outline-none focus:border-electric-500"
            />
          </div>
          <button
            onClick={handleRun}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-xl bg-violetx-500 hover:bg-violetx-400 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition"
          >
            <Sparkles className={`h-4 w-4 ${running ? 'animate-spin' : ''}`} />
            {running ? 'Investigating...' : 'Launch Investigation'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Sidebar List */}
        <div className="xl:col-span-4 space-y-2.5 max-h-[760px] overflow-auto pr-1">
          {investigations.length === 0 ? (
            <div className="glass-panel rounded-2xl p-6 text-center text-xs text-slate-400">
              No investigations yet. Launch one above or run a Watchtower scan.
            </div>
          ) : (
            investigations.map((inv) => (
              <div
                key={inv.id}
                onClick={() => setSelectedId(inv.id)}
                className={`cursor-pointer rounded-2xl border p-4 transition ${
                  selectedId === inv.id
                    ? 'border-electric-500 bg-navy-800/90'
                    : 'border-navy-700/70 bg-navy-900/60 hover:border-navy-500'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-white">{inv.symbol}</span>
                  <ProvenanceBadge mode={inv.data_mode} compact />
                </div>
                <p className="text-xs text-slate-200 mt-1 line-clamp-2">{inv.summary_headline}</p>
                <div className="flex items-center justify-between mt-2 text-[10px] text-slate-400">
                  <span>{inv.trigger_type} · {inv.confidence_level} CONF</span>
                  <span>{formatTime(inv.created_at)}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Full Report Detail */}
        <div className="xl:col-span-8">
          {!selected ? (
            <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
              Select an investigation report to inspect full evidence and agent traces.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Executive Header */}
              <div className="glass-panel rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-lg font-bold text-white">{selected.symbol}</span>
                    <span className="text-sm text-slate-400">{selected.company_name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ProvenanceBadge mode={selected.data_mode} />
                    <span className="rounded-full border border-violetx-500/40 bg-violetx-500/15 px-2.5 py-0.5 text-[10px] font-mono text-violetx-300">
                      {selected.confidence_level} CONFIDENCE
                    </span>
                  </div>
                </div>
                <p className="text-sm text-slate-100 leading-relaxed">{selected.report.what_happened}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2">
                  <div className="rounded-xl bg-navy-900/75 border border-navy-700/70 p-3">
                    <div className="text-[10px] uppercase tracking-wider text-cyanx-400 font-semibold mb-1">Why Was It Flagged?</div>
                    <p className="text-slate-300">{selected.report.why_flagged}</p>
                  </div>
                  <div className="rounded-xl bg-navy-900/75 border border-navy-700/70 p-3">
                    <div className="text-[10px] uppercase tracking-wider text-cyanx-400 font-semibold mb-1">Historical Baseline Behavior</div>
                    <p className="text-slate-300">{selected.report.historical_behavior}</p>
                  </div>
                </div>
              </div>

              {/* Epistemic Separation Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass-panel rounded-2xl p-4 border-t-2 border-t-emerald-500/70">
                  <h4 className="text-xs font-semibold text-emerald-300 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Verified Facts
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4">
                    {selected.report.verified_facts.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div className="glass-panel rounded-2xl p-4 border-t-2 border-t-blue-500/70">
                  <h4 className="text-xs font-semibold text-blue-300 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                    <ExternalLink className="h-3.5 w-3.5" /> Source-Reported Claims
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4">
                    {selected.report.source_reported_claims.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div className="glass-panel rounded-2xl p-4 border-t-2 border-t-cyan-500/70">
                  <h4 className="text-xs font-semibold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                    <Lightbulb className="h-3.5 w-3.5" /> AI-Generated Inferences
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4">
                    {selected.report.ai_inferences.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
                <div className="glass-panel rounded-2xl p-4 border-t-2 border-t-violet-500/70">
                  <h4 className="text-xs font-semibold text-violet-300 uppercase tracking-wider flex items-center gap-1.5 mb-2">
                    <HelpCircle className="h-3.5 w-3.5" /> AI-Generated Hypotheses (Not Causation)
                  </h4>
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4">
                    {selected.report.ai_hypotheses.map((f, i) => <li key={i}>{f}</li>)}
                  </ul>
                </div>
              </div>

              {/* Alternatives & Uncertainties */}
              <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <h4 className="font-semibold text-amber-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5 mb-2">
                    <AlertTriangle className="h-3.5 w-3.5" /> Alternative Explanations
                  </h4>
                  <ul className="space-y-1 text-slate-300 list-disc pl-4">
                    {selected.report.alternative_explanations.map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
                <div>
                  <h4 className="font-semibold text-slate-300 uppercase tracking-wider text-[11px] mb-2">Uncertainties & Limitations</h4>
                  <ul className="space-y-1 text-slate-400 list-disc pl-4">
                    {selected.report.uncertainties.map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              </div>

              {/* Supporting Evidence */}
              <div className="glass-panel rounded-2xl p-5">
                <h4 className="text-sm font-semibold text-white mb-3">Supporting Evidence & Source References ({selected.evidence_items.length})</h4>
                <div className="space-y-3">
                  {selected.evidence_items.map((ev) => (
                    <div key={ev.id} className="rounded-xl border border-navy-700/80 bg-navy-900/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-navy-800 px-1.5 py-0.5 text-[10px] font-mono text-cyanx-300">{ev.type}</span>
                          <SentimentBadge sentiment={ev.sentiment} />
                          <span className="text-[10px] text-slate-400">{ev.company_association}</span>
                        </div>
                        <ProvenanceBadge mode={ev.data_mode} compact />
                      </div>
                      <a
                        href={ev.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 block text-xs font-semibold text-white hover:text-cyanx-300 transition"
                      >
                        {ev.headline} <ExternalLink className="inline h-3 w-3 ml-1" />
                      </a>
                      <p className="text-[11px] text-slate-400 mt-1">{ev.summary}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between text-[10px] text-slate-500">
                        <span>{ev.source_name} · {ev.published_at.slice(0, 10)}</span>
                        <span className="font-mono text-slate-400">{ev.evidence_classification}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 7-Agent Execution Trace */}
              <div className="glass-panel rounded-2xl p-5">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
                  <Bot className="h-4 w-4 text-electric-400" />
                  Multi-Agent Execution Trace ({selected.agent_traces.length} Agents)
                </h4>
                <div className="space-y-2.5">
                  {selected.agent_traces.map((tr) => (
                    <div key={tr.agent} className="rounded-xl border border-navy-700/70 bg-navy-900/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-semibold text-cyanx-300">{tr.agent}</span>
                          <span className="text-[11px] text-slate-500 ml-2">{tr.role}</span>
                        </div>
                        <ProvenanceBadge mode={tr.data_mode} compact />
                      </div>
                      <p className="text-xs text-slate-200 mt-1">{tr.summary}</p>
                      <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-400 list-disc pl-4">
                        {tr.findings.map((f, idx) => <li key={idx}>{f}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
