import { useEffect, useState } from 'react'
import { Bar, BarChart, Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDownRight, ArrowUpRight, LineChart as LineIcon } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, formatINR, formatTime } from '../components/Badges'
import type { MarketOverview, MarketQuote } from '../types'

interface Props {
  overview: MarketOverview | null
  initialSymbol?: string
  replayMode: boolean
}

export function MarketIntelPage({ overview, initialSymbol, replayMode }: Props) {
  const [symbol, setSymbol] = useState(initialSymbol || 'NIFTY50')
  const [series, setSeries] = useState<MarketQuote | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (initialSymbol) setSymbol(initialSymbol)
  }, [initialSymbol])

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .marketSeries(symbol, replayMode)
      .then((res) => active && setSeries(res))
      .catch(() => active && setSeries(null))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [symbol, replayMode])

  const allSymbols = [
    ...(overview?.indices || []).map((i) => ({ symbol: i.symbol, name: i.name, type: 'INDEX' })),
    ...(overview?.stocks || []).map((s) => ({ symbol: s.symbol, name: s.name, type: 'STOCK' })),
  ]

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <LineIcon className="h-5 w-5 text-cyanx-400" />
            Market Intelligence Explorer (NSE / BSE)
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Historical OHLCV trend, volume activity, and provenance metadata for benchmark indices and large-cap Indian equities.
          </p>
        </div>
        <select
          value={symbol}
          onChange={(e) => setSymbol(e.target.value)}
          className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white focus:outline-none focus:border-electric-500 min-w-[240px]"
        >
          {allSymbols.map((item) => (
            <option key={item.symbol} value={item.symbol}>
              [{item.type}] {item.symbol} — {item.name}
            </option>
          ))}
        </select>
      </div>

      {loading || !series ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-sm text-slate-400">
          {loading ? `Loading ${symbol} historical series...` : 'Select a symbol to inspect.'}
        </div>
      ) : (
        <>
          <div className="glass-panel rounded-2xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xl font-bold text-white">{series.symbol}</span>
                  <span className="rounded bg-navy-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">{series.exchange}</span>
                  <ProvenanceBadge mode={series.data_mode} />
                </div>
                <div className="text-sm text-slate-400 mt-0.5">{series.name} · {series.sector}</div>
              </div>
              <div className="text-right">
                <div className="text-2xl font-bold text-white tabular-nums">
                  {series.is_index ? series.price.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : formatINR(series.price)}
                </div>
                <div className={`inline-flex items-center text-xs font-semibold tabular-nums ${series.change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {series.change_pct >= 0 ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                  {series.change >= 0 ? '+' : ''}{series.change.toFixed(2)} ({series.change_pct >= 0 ? '+' : ''}{series.change_pct.toFixed(2)}%)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mt-5">
              {[
                { label: 'Open', value: series.is_index ? series.open.toLocaleString('en-IN') : formatINR(series.open) },
                { label: 'High / Low', value: `${series.high.toLocaleString('en-IN')} / ${series.low.toLocaleString('en-IN')}` },
                { label: 'Volume', value: series.volume.toLocaleString('en-IN') },
                { label: '20D Avg Vol', value: series.avg_volume_20d.toLocaleString('en-IN') },
                { label: 'Period High', value: series.range_high.toLocaleString('en-IN') },
                { label: 'P/E Ref', value: series.pe_ratio ? `${series.pe_ratio}×` : 'Index' },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-navy-900/70 border border-navy-700/70 p-3">
                  <div className="text-[10px] text-slate-400 uppercase tracking-wider">{stat.label}</div>
                  <div className="text-xs font-mono font-semibold text-white mt-1 tabular-nums">{stat.value}</div>
                </div>
              ))}
            </div>
            <div className="mt-3 text-[11px] text-slate-500">
              Source: <span className="text-slate-300">{series.source}</span> · Observed: {formatTime(series.observed_at)}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-white mb-4">Historical Closing Price Trend</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series.history || []}>
                  <defs>
                    <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e2d52" />
                  <XAxis dataKey="date" stroke="#64748b" fontSize={11} minTickGap={25} />
                  <YAxis stroke="#64748b" fontSize={11} domain={['auto', 'auto']} />
                  <Tooltip contentStyle={{ backgroundColor: '#0b1224', borderColor: '#243458', borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="close" stroke="#60a5fa" strokeWidth={2} fillOpacity={1} fill="url(#priceGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-white mb-4">Trading Volume Profile</h3>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series.history || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e2d52" />
                  <XAxis dataKey="date" stroke="#64748b" fontSize={11} minTickGap={25} />
                  <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => `${(v / 1_000_000).toFixed(1)}M`} />
                  <Tooltip contentStyle={{ backgroundColor: '#0b1224', borderColor: '#243458', borderRadius: 12, fontSize: 12 }} />
                  <Bar dataKey="volume" fill="#22d3ee" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {series.risk_factors && series.risk_factors.length > 0 && (
            <div className="glass-panel rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-white mb-2">Structural Business & Risk Factors</h3>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                {series.risk_factors.map((r) => <li key={r}>{r}</li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  )
}
