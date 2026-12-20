import { Activity, ArrowDownRight, ArrowUpRight, FileSearch, Radar, ShieldAlert, TrendingUp } from 'lucide-react'
import { Bar, BarChart, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ProvenanceBadge, SeverityBadge, formatINR, formatTime } from '../components/Badges'
import type { Investigation, MarketAlert, MarketOverview, PageId } from '../types'

interface Props {
  overview: MarketOverview | null
  alerts: MarketAlert[]
  investigations: Investigation[]
  replayMode: boolean
  onNavigate: (page: PageId, symbol?: string) => void
  onRunScan: () => void
  scanning: boolean
}

export function OverviewPage({ overview, alerts, investigations, replayMode, onNavigate, onRunScan, scanning }: Props) {
  if (!overview) {
    return (
      <div className="glass-panel rounded-2xl p-10 text-center text-slate-400">
        Loading Indian market intelligence overview...
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Workflow Banner */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-l-4 border-l-electric-500">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-xs font-mono uppercase tracking-widest text-cyanx-400">
              Autonomous Intelligence Pipeline
            </span>
            <ProvenanceBadge mode={replayMode ? 'HISTORICAL' : overview.data_mode} />
          </div>
          <h2 className="text-lg font-semibold text-white">
            Monitor → Detect → Alert → Investigate → Collect Evidence → Explain
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {replayMode
              ? 'Viewing isolated HISTORICAL REPLAY dataset (Feb 2025 archive). Switch toggle in header to attempt live/delayed data.'
              : `Last refresh: ${formatTime(overview.last_refresh_at)} · Source status: ${overview.provider_status}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={onRunScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-xl bg-electric-600 hover:bg-electric-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition"
          >
            <Radar className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning Markets...' : 'Run Watchtower Scan'}
          </button>
          <button
            onClick={() => onNavigate('investigations')}
            className="inline-flex items-center gap-2 rounded-xl border border-navy-600 bg-navy-800/70 hover:border-electric-500/60 px-4 py-2 text-xs font-medium text-slate-200 transition"
          >
            <FileSearch className="h-4 w-4 text-cyanx-400" />
            View Reports ({investigations.length})
          </button>
        </div>
      </div>

      {/* Index Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {overview.indices.map((idx) => {
          const up = idx.change_pct >= 0
          return (
            <div
              key={idx.symbol}
              onClick={() => onNavigate('market', idx.symbol)}
              className="glass-panel glass-panel-hover cursor-pointer rounded-2xl p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-slate-400">{idx.name}</div>
                  <div className="text-xl font-bold text-white tabular-nums mt-1">
                    {idx.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </div>
                </div>
                <ProvenanceBadge mode={idx.data_mode} compact />
              </div>
              <div className="flex items-center justify-between mt-3">
                <span className={`inline-flex items-center text-xs font-semibold tabular-nums ${up ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                  {idx.change >= 0 ? '+' : ''}
                  {idx.change.toFixed(2)} ({idx.change_pct >= 0 ? '+' : ''}
                  {idx.change_pct.toFixed(2)}%)
                </span>
                <div className="h-10 w-24">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={idx.sparkline || []}>
                      <Line
                        type="monotone"
                        dataKey="close"
                        stroke={up ? '#34d399' : '#fb7185'}
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="text-[10px] text-slate-500 mt-2 truncate">{idx.source}</div>
            </div>
          )
        })}
      </div>

      {/* Main Grid: Sector Performance + Recent Alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="glass-panel rounded-2xl p-5 xl:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-electric-400" />
                Sector Performance (Average 1D %)
              </h3>
              <p className="text-xs text-slate-400">Aggregated across tracked NSE large-cap constituents</p>
            </div>
            <ProvenanceBadge mode={overview.data_mode} compact />
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.sectors} layout="vertical" margin={{ left: 10, right: 20 }}>
                <XAxis type="number" stroke="#64748b" fontSize={11} tickFormatter={(v) => `${v}%`} />
                <YAxis type="category" dataKey="sector" stroke="#94a3b8" fontSize={11} width={140} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0b1224', borderColor: '#243458', borderRadius: 12, fontSize: 12 }}
                  formatter={(v: number) => [`${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, 'Avg 1D Change']}
                />
                <Bar dataKey="avg_change_pct" radius={[0, 6, 6, 0]}>
                  {overview.sectors.map((entry) => (
                    <Cell key={entry.sector} fill={entry.avg_change_pct >= 0 ? '#22d3ee' : '#fb7185'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Recent Watchtower Alerts
            </h3>
            <button onClick={() => onNavigate('watchtower')} className="text-xs text-cyanx-400 hover:underline">
              All alerts
            </button>
          </div>
          <div className="space-y-2.5 flex-1 overflow-auto max-h-64 pr-1">
            {alerts.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">
                No alerts recorded in this mode yet. Click &ldquo;Run Watchtower Scan&rdquo; to evaluate statistical anomalies.
              </div>
            ) : (
              alerts.slice(0, 5).map((a) => (
                <div
                  key={a.id}
                  onClick={() => onNavigate('investigations')}
                  className="cursor-pointer rounded-xl border border-navy-700/80 bg-navy-900/70 hover:border-electric-500/50 p-3 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-white">{a.symbol}</span>
                    <SeverityBadge severity={a.severity} />
                  </div>
                  <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">{a.explanation}</p>
                  <div className="flex items-center justify-between mt-2 text-[10px] text-slate-500">
                    <span>{formatTime(a.detected_at)}</span>
                    <ProvenanceBadge mode={a.data_mode} compact />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Grid: Key NSE/BSE Stocks + Recent Investigations */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="glass-panel rounded-2xl p-5 xl:col-span-2 overflow-hidden">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-cyanx-400" />
              Tracked NSE / BSE Stocks
            </h3>
            <button onClick={() => onNavigate('market')} className="text-xs text-cyanx-400 hover:underline">
              Open Explorer
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-400 border-b border-navy-700/70">
                  <th className="text-left py-2 pr-3 font-medium">Symbol</th>
                  <th className="text-left py-2 pr-3 font-medium">Sector</th>
                  <th className="text-right py-2 pr-3 font-medium">Price</th>
                  <th className="text-right py-2 pr-3 font-medium">1D %</th>
                  <th className="text-right py-2 pr-3 font-medium">Volume</th>
                  <th className="text-center py-2 font-medium">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800/70">
                {overview.stocks.slice(0, 10).map((s) => (
                  <tr
                    key={s.symbol}
                    onClick={() => onNavigate('market', s.symbol)}
                    className="cursor-pointer hover:bg-navy-800/50 transition"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold text-white">{s.symbol}</div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[160px]">{s.name}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">{s.sector}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-white tabular-nums">{formatINR(s.price)}</td>
                    <td className={`py-2.5 pr-3 text-right font-mono font-semibold tabular-nums ${s.change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {s.change_pct >= 0 ? '+' : ''}
                      {s.change_pct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-300 tabular-nums">
                      {(s.volume / 1_000_000).toFixed(2)}M
                    </td>
                    <td className="py-2.5 text-center">
                      <ProvenanceBadge mode={s.data_mode} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <FileSearch className="h-4 w-4 text-violetx-400" />
              Recent Investigations
            </h3>
            <button onClick={() => onNavigate('investigations')} className="text-xs text-cyanx-400 hover:underline">
              Open Engine
            </button>
          </div>
          <div className="space-y-3">
            {investigations.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">
                No investigations generated yet in this mode.
              </div>
            ) : (
              investigations.slice(0, 4).map((inv) => (
                <div
                  key={inv.id}
                  onClick={() => onNavigate('investigations')}
                  className="cursor-pointer rounded-xl border border-navy-700/80 bg-navy-900/70 hover:border-violetx-500/50 p-3 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-white">{inv.symbol}</span>
                    <span className="text-[10px] font-mono text-violetx-400">{inv.confidence_level} CONF</span>
                  </div>
                  <p className="text-xs text-slate-200 mt-1 line-clamp-2">{inv.summary_headline}</p>
                  <div className="flex items-center justify-between mt-2 text-[10px] text-slate-500">
                    <span>{inv.evidence_items.length} evidence items · {inv.agent_traces.length} agents</span>
                    <ProvenanceBadge mode={inv.data_mode} compact />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
