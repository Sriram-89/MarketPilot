import { useCallback, useEffect, useState } from 'react'
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis } from 'recharts'
import { AlertTriangle, Briefcase, Plus, Trash2 } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, formatINR } from '../components/Badges'
import type { PortfolioHolding } from '../types'

const COLORS = ['#3b82f6', '#22d3ee', '#8b5cf6', '#34d399', '#fbbf24', '#fb7185', '#94a3b8']
const SYMBOLS = ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'BHARTIARTL', 'ITC', 'LT', 'TATAMOTORS', 'SUNPHARMA', 'WIPRO', 'AXISBANK', 'MARUTI', 'HCLTECH', 'ADANIENT']

export function PortfolioPage({ replayMode, onToast }: { replayMode: boolean; onToast: (msg: string, t?: 'success' | 'error') => void }) {
  const [data, setData] = useState<{ holdings: PortfolioHolding[]; summary: any; sector_exposure: any[]; disclaimer: string } | null>(null)
  const [symbol, setSymbol] = useState('INFY')
  const [qty, setQty] = useState('10')
  const [price, setPrice] = useState('1850')

  const load = useCallback(async () => {
    try {
      setData(await api.portfolio(replayMode))
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }, [replayMode, onToast])

  useEffect(() => {
    load()
  }, [load])

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await api.addHolding({ symbol, quantity: Number(qty), avg_buy_price: Number(price) })
      onToast(`Added ${qty} shares of ${symbol} to hypothetical portfolio.`)
      await load()
    } catch (err: any) {
      onToast(err.message, 'error')
    }
  }

  const handleDelete = async (id: string) => {
    await api.deleteHolding(id)
    onToast('Removed holding from hypothetical portfolio.')
    await load()
  }

  if (!data) return <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">Loading portfolio risk analysis...</div>

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-electric-400" />
            Hypothetical Portfolio Risk Awareness
            <ProvenanceBadge mode={data.summary.data_mode} compact />
          </h2>
          <p className="text-xs text-slate-400 mt-1">{data.disclaimer}</p>
        </div>
        <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-2">
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white">
            {SYMBOLS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <input type="number" step="1" min="1" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Qty" className="w-20 rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white" />
          <input type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Avg ₹" className="w-28 rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white" />
          <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-electric-600 hover:bg-electric-500 px-3.5 py-2 text-xs font-semibold text-white">
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
        </form>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Current Value', val: formatINR(data.summary.total_value, 0) },
          { label: 'Invested Value', val: formatINR(data.summary.total_invested, 0) },
          { label: 'Unrealized P&L', val: `${formatINR(data.summary.total_pnl, 0)} (${data.summary.total_pnl_pct >= 0 ? '+' : ''}${data.summary.total_pnl_pct}%)`, color: data.summary.total_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400' },
          { label: 'Concentration (HHI)', val: `${data.summary.hhi_concentration} · ${data.summary.risk_level}` },
        ].map((k) => (
          <div key={k.label} className="glass-panel rounded-2xl p-4">
            <div className="text-[11px] text-slate-400">{k.label}</div>
            <div className={`text-lg font-bold font-mono mt-1 tabular-nums ${k.color || 'text-white'}`}>{k.val}</div>
          </div>
        ))}
      </div>

      {data.summary.risk_warnings?.length > 0 && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>{data.summary.risk_warnings.join(' ')}</div>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Company Allocation</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data.holdings} dataKey="weight_pct" nameKey="symbol" innerRadius={55} outerRadius={90} paddingAngle={3}>
                  {data.holdings.map((h, i) => <Cell key={h.id} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#0b1224', borderColor: '#243458', borderRadius: 12, fontSize: 12 }} formatter={(v: number) => [`${v}%`, 'Weight']} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Sector Exposure (%)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.sector_exposure}>
                <XAxis dataKey="sector" stroke="#94a3b8" fontSize={10} />
                <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => `${v}%`} />
                <Tooltip contentStyle={{ backgroundColor: '#0b1224', borderColor: '#243458', borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="weight_pct" fill="#22d3ee" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Holdings Table */}
      <div className="glass-panel rounded-2xl p-5 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-slate-400 border-b border-navy-700/70">
              <th className="text-left py-2 pr-3">Symbol</th>
              <th className="text-left py-2 pr-3">Sector</th>
              <th className="text-right py-2 pr-3">Qty</th>
              <th className="text-right py-2 pr-3">Avg Buy</th>
              <th className="text-right py-2 pr-3">Current</th>
              <th className="text-right py-2 pr-3">Weight</th>
              <th className="text-right py-2 pr-3">P&L</th>
              <th className="text-right py-2">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-800/70">
            {data.holdings.map((h) => (
              <tr key={h.id}>
                <td className="py-2.5 pr-3 font-mono font-semibold text-white">{h.symbol}</td>
                <td className="py-2.5 pr-3 text-slate-300">{h.sector}</td>
                <td className="py-2.5 pr-3 text-right font-mono">{h.quantity}</td>
                <td className="py-2.5 pr-3 text-right font-mono">{formatINR(h.avg_buy_price)}</td>
                <td className="py-2.5 pr-3 text-right font-mono">{formatINR(h.current_price)}</td>
                <td className="py-2.5 pr-3 text-right font-mono">{h.weight_pct.toFixed(1)}%</td>
                <td className={`py-2.5 pr-3 text-right font-mono font-semibold ${h.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {formatINR(h.pnl, 0)} ({h.pnl_pct >= 0 ? '+' : ''}{h.pnl_pct}%)
                </td>
                <td className="py-2.5 text-right">
                  <button onClick={() => handleDelete(h.id)} className="text-slate-500 hover:text-rose-400 transition">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
