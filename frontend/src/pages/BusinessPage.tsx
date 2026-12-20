import { useEffect, useState } from 'react'
import { Building2, ExternalLink, Landmark } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, formatINR } from '../components/Badges'
import type { MacroIndicator, NewsArticle, PageId } from '../types'

interface Props {
  replayMode: boolean
  onNavigate: (page: PageId, symbol?: string) => void
}

export function BusinessPage({ replayMode, onNavigate }: Props) {
  const [tab, setTab] = useState<'companies' | 'macro'>('companies')
  const [biz, setBiz] = useState<{ data_mode: string; sectors: any[]; profiles: any[] } | null>(null)
  const [macro, setMacro] = useState<{ note: string; indicators: MacroIndicator[]; macro_news: NewsArticle[] } | null>(null)

  useEffect(() => {
    api.businessProfiles(replayMode).then(setBiz).catch(() => setBiz(null))
    api.macro(replayMode).then(setMacro).catch(() => setMacro(null))
  }, [replayMode])

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            {tab === 'companies' ? <Building2 className="h-5 w-5 text-electric-400" /> : <Landmark className="h-5 w-5 text-cyanx-400" />}
            Business & Macroeconomic Intelligence Centre
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Listed company profiles, operational risks, sector comparisons, plus RBI monetary policy and Indian economic indicators.
          </p>
        </div>
        <div className="flex rounded-xl border border-navy-600 bg-navy-900 p-1 text-xs">
          <button
            onClick={() => setTab('companies')}
            className={`rounded-lg px-3 py-1.5 font-medium transition ${tab === 'companies' ? 'bg-electric-600 text-white' : 'text-slate-400 hover:text-white'}`}
          >
            Companies & Sectors
          </button>
          <button
            onClick={() => setTab('macro')}
            className={`rounded-lg px-3 py-1.5 font-medium transition ${tab === 'macro' ? 'bg-electric-600 text-white' : 'text-slate-400 hover:text-white'}`}
          >
            RBI & Macro Indicators
          </button>
        </div>
      </div>

      {tab === 'companies' ? (
        !biz ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">Loading company profiles...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {biz.profiles.map((p) => (
              <div key={p.symbol} className="glass-panel glass-panel-hover rounded-2xl p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-sm font-bold text-white">{p.symbol}</div>
                    <div className="text-xs text-slate-400">{p.name}</div>
                  </div>
                  <ProvenanceBadge mode={p.data_mode} compact />
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px] bg-navy-900/70 rounded-xl p-2.5 border border-navy-700/60">
                  <div>
                    <div className="text-slate-500 text-[10px]">Price</div>
                    <div className="font-mono font-semibold text-white">{formatINR(p.price, 0)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[10px]">1D %</div>
                    <div className={`font-mono font-semibold ${p.change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {p.change_pct >= 0 ? '+' : ''}{p.change_pct.toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[10px]">Ref P/E</div>
                    <div className="font-mono text-slate-200">{p.pe_ratio ?? '—'}×</div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-300">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Key Operational Risks</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-slate-400">
                    {(p.risk_factors || []).slice(0, 2).map((rf: string) => <li key={rf}>{rf}</li>)}
                  </ul>
                </div>
                <div className="mt-auto pt-2 border-t border-navy-800 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">{p.recent_news_count} news · {p.investigation_count} reports</span>
                  <button
                    onClick={() => onNavigate('market', p.symbol)}
                    className="text-cyanx-400 hover:underline font-medium"
                  >
                    Explore →
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : !macro ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">Loading macroeconomic indicators...</div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            {macro.note}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {macro.indicators.map((ind) => (
              <div key={ind.id} className="glass-panel rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">{ind.name}</div>
                    <div className="text-[10px] text-slate-400">{ind.status_label}</div>
                  </div>
                  <ProvenanceBadge mode={ind.data_mode} compact />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold font-mono text-white tabular-nums">
                    {ind.value !== null ? `${ind.value}${ind.unit}` : 'Unavailable'}
                  </span>
                  {ind.previous_value !== null && (
                    <span className="text-xs font-mono text-slate-400">prev {ind.previous_value}{ind.unit}</span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400 space-y-0.5">
                  <div><strong>Reference period:</strong> {ind.reference_period}</div>
                  <div><strong>Publication date:</strong> {ind.publication_date || 'N/A'}</div>
                </div>
                <p className="text-xs text-slate-300">{ind.commentary}</p>
                <div className="flex items-center justify-between pt-2 border-t border-navy-800 text-[10px]">
                  <span className="text-slate-500">{ind.source}</span>
                  <a href={ind.source_url} target="_blank" rel="noopener noreferrer" className="text-cyanx-400 hover:underline inline-flex items-center gap-1">
                    Source <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
          <div className="glass-panel rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-white mb-3">Macroeconomic & RBI News Feed</h3>
            {macro.macro_news.length === 0 ? (
              <div className="text-xs text-slate-400">No macro news loaded in this mode.</div>
            ) : (
              <div className="space-y-2.5">
                {macro.macro_news.map((n) => (
                  <div key={n.id} className="rounded-xl border border-navy-700/70 bg-navy-900/70 p-3 flex flex-col gap-1">
                    <a href={n.canonical_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-white hover:text-cyanx-300">
                      {n.title} <ExternalLink className="inline h-3 w-3 ml-1" />
                    </a>
                    <span className="text-[10px] text-slate-400">{n.source_name} · {n.published_at.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
