import { useState } from 'react'
import { FileSearch, Radar, Sliders } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, SeverityBadge, formatINR, formatTime } from '../components/Badges'
import type { MarketAlert, PageId } from '../types'

interface Props {
  alerts: MarketAlert[]
  replayMode: boolean
  onRefreshAll: () => void
  onNavigate: (page: PageId) => void
  onToast: (msg: string, type?: 'success' | 'error') => void
}

export function WatchtowerPage({ alerts, replayMode, onRefreshAll, onNavigate, onToast }: Props) {
  const [priceZ, setPriceZ] = useState(2.0)
  const [volZ, setVolZ] = useState(2.0)
  const [volRatio, setVolRatio] = useState(1.6)
  const [autoInv, setAutoInv] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [lastScan, setLastScan] = useState<any | null>(null)
  const [investigatingSym, setInvestigatingSym] = useState<string | null>(null)

  const handleScan = async () => {
    setScanning(true)
    try {
      const res = await api.runScan({
        replay_mode: replayMode,
        auto_investigate: autoInv,
        price_zscore_threshold: priceZ,
        volume_zscore_threshold: volZ,
        volatility_ratio_threshold: volRatio,
      })
      setLastScan(res)
      onToast(
        `Scan complete: ${res.symbols_scanned} symbols checked, ${res.anomalies_detected} anomalies, ${res.investigations_triggered.length} investigation(s) triggered.`
      )
      onRefreshAll()
    } catch (e: any) {
      onToast(e.message || 'Watchtower scan failed', 'error')
    } finally {
      setScanning(false)
    }
  }

  const handleInvestigate = async (sym: string) => {
    setInvestigatingSym(sym)
    try {
      await api.runInvestigation(sym, replayMode)
      onToast(`Multi-agent investigation completed for ${sym}.`)
      onRefreshAll()
      onNavigate('investigations')
    } catch (e: any) {
      onToast(e.message || 'Investigation failed', 'error')
    } finally {
      setInvestigatingSym(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Radar className="h-5 w-5 text-electric-400" />
              Autonomous Market Watchtower
              <ProvenanceBadge mode={replayMode ? 'HISTORICAL' : 'DELAYED'} compact />
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Python statistical anomaly detection (Pandas, NumPy, Scikit-learn): rolling price Z-score, volume Z-score,
              5D/30D volatility ratio, and multivariate Isolation Forest scoring.
            </p>
          </div>
          <button
            onClick={handleScan}
            disabled={scanning}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-electric-600 hover:bg-electric-500 disabled:opacity-60 px-5 py-2.5 text-xs font-semibold text-white transition"
          >
            <Radar className={`h-4 w-4 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Running Statistical Scan...' : replayMode ? 'Run Historical Replay Scan' : 'Scan Watchlist Now'}
          </button>
        </div>

        {/* Configurable thresholds */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-4 gap-4 border-t border-navy-700/70 pt-4">
          <label className="text-xs text-slate-300 space-y-1.5">
            <span className="flex items-center justify-between">
              <span className="flex items-center gap-1"><Sliders className="h-3 w-3 text-cyanx-400" /> Price Z-score (σ)</span>
              <span className="font-mono text-cyanx-400">{priceZ.toFixed(1)}</span>
            </span>
            <input type="range" min={1.0} max={4.0} step={0.1} value={priceZ} onChange={(e) => setPriceZ(Number(e.target.value))} className="w-full accent-electric-500" />
          </label>
          <label className="text-xs text-slate-300 space-y-1.5">
            <span className="flex items-center justify-between">
              <span>Volume Z-score (σ)</span>
              <span className="font-mono text-cyanx-400">{volZ.toFixed(1)}</span>
            </span>
            <input type="range" min={1.0} max={4.0} step={0.1} value={volZ} onChange={(e) => setVolZ(Number(e.target.value))} className="w-full accent-electric-500" />
          </label>
          <label className="text-xs text-slate-300 space-y-1.5">
            <span className="flex items-center justify-between">
              <span>Volatility Ratio (×)</span>
              <span className="font-mono text-cyanx-400">{volRatio.toFixed(1)}</span>
            </span>
            <input type="range" min={1.1} max={3.0} step={0.1} value={volRatio} onChange={(e) => setVolRatio(Number(e.target.value))} className="w-full accent-electric-500" />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300 pt-4 cursor-pointer">
            <input type="checkbox" checked={autoInv} onChange={(e) => setAutoInv(e.target.checked)} className="h-4 w-4 accent-electric-500 rounded" />
            Auto-launch 7-Agent Investigation on HIGH/CRITICAL alerts
          </label>
        </div>
      </div>

      {/* Statistical Scan Matrix */}
      {lastScan && (
        <div className="glass-panel rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-white">Latest Statistical Evaluation Matrix</h3>
            <span className="text-xs text-slate-400 font-mono">
              {lastScan.symbols_scanned} scanned · {lastScan.anomalies_detected} flagged · {formatTime(lastScan.scanned_at)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-400 border-b border-navy-700/70">
                  <th className="text-left py-2 pr-3">Symbol</th>
                  <th className="text-right py-2 pr-3">Price</th>
                  <th className="text-right py-2 pr-3">1D %</th>
                  <th className="text-right py-2 pr-3">Price Z</th>
                  <th className="text-right py-2 pr-3">Vol Ratio</th>
                  <th className="text-right py-2 pr-3">Volty Ratio</th>
                  <th className="text-right py-2 pr-3">IsoForest</th>
                  <th className="text-center py-2 pr-3">Severity</th>
                  <th className="text-right py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800/70">
                {lastScan.results.map((r: any) => (
                  <tr key={r.symbol} className={r.is_anomaly ? 'bg-amber-500/5' : ''}>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold text-white">{r.symbol}</div>
                      <div className="text-[10px] text-slate-500">{r.sector}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{formatINR(r.price)}</td>
                    <td className={`py-2.5 pr-3 text-right font-mono font-semibold tabular-nums ${r.change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {r.change_pct >= 0 ? '+' : ''}
                      {r.change_pct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{r.metrics.price_zscore?.toFixed(2)}σ</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{r.metrics.volume_ratio?.toFixed(2)}×</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{r.metrics.volatility_ratio?.toFixed(2)}×</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      <span className={r.metrics.isolation_forest_outlier ? 'text-rose-400 font-semibold' : 'text-slate-300'}>
                        {r.metrics.isolation_forest_score?.toFixed(1)}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-center">
                      <SeverityBadge severity={r.severity} />
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => handleInvestigate(r.symbol)}
                        disabled={investigatingSym === r.symbol}
                        className="inline-flex items-center gap-1 rounded-lg border border-navy-600 bg-navy-800 hover:border-cyanx-500/60 px-2.5 py-1 text-[11px] text-cyanx-300 transition"
                      >
                        <FileSearch className="h-3 w-3" />
                        {investigatingSym === r.symbol ? 'Running...' : 'Investigate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Persisted Alerts */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-white">Generated Alerts ({alerts.length})</h3>
          <ProvenanceBadge mode={replayMode ? 'HISTORICAL' : 'DELAYED'} compact />
        </div>
        {alerts.length === 0 ? (
          <div className="text-xs text-slate-400 py-8 text-center">
            No alerts detected in this mode. Adjust sensitivity thresholds or run a scan above.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {alerts.map((a) => (
              <div key={a.id} className="rounded-xl border border-navy-700/80 bg-navy-900/75 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-white">{a.symbol}</span>
                      <SeverityBadge severity={a.severity} />
                      <ProvenanceBadge mode={a.data_mode} compact />
                    </div>
                    <div className="text-xs text-slate-300 mt-0.5">{a.company_name} · {a.sector}</div>
                  </div>
                  <span className="text-[10px] font-mono uppercase text-slate-400">{a.status}</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{a.explanation}</p>
                <div className="flex flex-wrap gap-2 text-[10px] font-mono text-cyanx-300">
                  <span className="rounded bg-navy-800 px-2 py-0.5">Price Z: {a.metrics.price_zscore ?? '—'}σ</span>
                  <span className="rounded bg-navy-800 px-2 py-0.5">Vol Ratio: {a.metrics.volume_ratio ?? '—'}×</span>
                  <span className="rounded bg-navy-800 px-2 py-0.5">IsoForest: {a.metrics.isolation_forest_score ?? '—'}/100</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-navy-800">
                  <span className="text-[10px] text-slate-500">{formatTime(a.detected_at)} · {a.source}</span>
                  <button
                    onClick={() => (a.investigation_id ? onNavigate('investigations') : handleInvestigate(a.symbol))}
                    className="inline-flex items-center gap-1 rounded-lg bg-electric-600/20 border border-electric-500/40 hover:bg-electric-600/35 px-3 py-1 text-[11px] font-medium text-electric-300 transition"
                  >
                    <FileSearch className="h-3.5 w-3.5" />
                    {a.investigation_id ? 'Open Report' : 'Investigate'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
