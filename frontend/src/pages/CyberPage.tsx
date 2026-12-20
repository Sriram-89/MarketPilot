import { useEffect, useState } from 'react'
import { ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, SeverityBadge, formatTime } from '../components/Badges'
import type { CyberAdvisory, NewsArticle } from '../types'

export function CyberPage({ replayMode }: { replayMode: boolean }) {
  const [data, setData] = useState<{ advisories: CyberAdvisory[]; incident_feed: NewsArticle[]; sector_exposure: any[]; data_mode: string; disclaimer: string } | null>(null)

  useEffect(() => {
    api.cyber(replayMode).then(setData).catch(() => setData(null))
  }, [replayMode])

  if (!data) {
    return <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">Loading Cybersecurity Intelligence Centre...</div>
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 border-l-4 border-l-rose-500/80">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-rose-400" />
          <h2 className="text-base font-semibold text-white">Cybersecurity Intelligence Centre</h2>
          <ProvenanceBadge mode={data.data_mode as any} compact />
        </div>
        <p className="text-xs text-slate-400 mt-1">{data.disclaimer}</p>
      </div>

      {/* Confirmed Advisories & Financial Scam Awareness */}
      <div>
        <h3 className="text-sm font-semibold text-white mb-3">Public Financial Phishing, Scam & Risk Advisories</h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.advisories.map((adv) => (
            <div key={adv.id} className="glass-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SeverityBadge severity={adv.severity} />
                  <span className="rounded bg-navy-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">{adv.category}</span>
                </div>
                <span className={`inline-flex items-center gap-1 text-[10px] font-mono ${adv.verification.startsWith('CONFIRMED') ? 'text-emerald-300' : 'text-amber-300'}`}>
                  <ShieldCheck className="h-3.5 w-3.5" /> {adv.verification}
                </span>
              </div>
              <h4 className="text-sm font-semibold text-white">{adv.title}</h4>
              <p className="text-xs text-slate-300 leading-relaxed">{adv.summary}</p>
              <div className="rounded-xl bg-navy-900/70 border border-navy-700/70 p-2.5 text-[11px] text-amber-200/90">
                <strong>Business / Investor Risk Note:</strong> {adv.risk_note}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                <span>Sectors: {adv.affected_sectors.join(', ')}</span>
                <a href={adv.source_url} target="_blank" rel="noopener noreferrer" className="text-cyanx-400 hover:underline inline-flex items-center gap-1">
                  {adv.source} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Incident News Feed + Sector Exposure */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="glass-panel rounded-2xl p-5 xl:col-span-2">
          <h3 className="text-sm font-semibold text-white mb-3">Monitored Public Cyber Incident Feed ({data.incident_feed.length})</h3>
          {data.incident_feed.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">
              No cybersecurity feed items ingested in this mode yet. Refresh live feeds from News Intelligence or toggle Historical Replay.
            </div>
          ) : (
            <div className="space-y-3">
              {data.incident_feed.map((n) => (
                <div key={n.id} className="rounded-xl border border-navy-700/80 bg-navy-900/70 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-rose-300">{n.source_name}</span>
                    <ProvenanceBadge mode={n.data_mode} compact />
                  </div>
                  <a href={n.canonical_url} target="_blank" rel="noopener noreferrer" className="block text-xs font-semibold text-white hover:text-cyanx-300 mt-1">
                    {n.title} <ExternalLink className="inline h-3 w-3 ml-1" />
                  </a>
                  <p className="text-[11px] text-slate-400 mt-1">{n.summary}</p>
                  <div className="text-[10px] text-slate-500 mt-1.5">
                    Published {formatTime(n.published_at)} · Symbols: {n.symbols.length ? n.symbols.join(', ') : 'General / Sector-wide'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Sector Cyber Exposure Matrix</h3>
          <div className="space-y-2.5">
            {data.sector_exposure.map((sec: any) => (
              <div key={sec.sector} className="rounded-xl border border-navy-700/70 bg-navy-900/70 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">{sec.sector}</span>
                  <span className="text-[10px] font-mono text-cyanx-400">{sec.companies.length} stocks</span>
                </div>
                <div className="flex gap-3 mt-1.5 text-[11px] text-slate-400">
                  <span>Advisories: <strong className="text-amber-300">{sec.advisory_count}</strong></span>
                  <span>Mentions: <strong className="text-rose-300">{sec.incident_mentions}</strong></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
