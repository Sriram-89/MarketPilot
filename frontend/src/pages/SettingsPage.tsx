import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, LogOut, Server, Settings as SettingsIcon, UserCheck } from 'lucide-react'
import { api, setToken } from '../api'
import { formatTime } from '../components/Badges'
import type { UserInfo } from '../types'

interface Props {
  user: UserInfo | null
  onUserChange: (u: UserInfo | null) => void
  onToast: (msg: string, t?: 'success' | 'error') => void
}

export function SettingsPage({ user, onUserChange, onToast }: Props) {
  const [status, setStatus] = useState<any>(null)
  const [logs, setLogs] = useState<any[]>([])
  const [refreshSec, setRefreshSec] = useState(300)
  const [priceZ, setPriceZ] = useState(2.0)
  const [volZ, setVolZ] = useState(2.0)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')

  const load = useCallback(async () => {
    const [st, lg] = await Promise.all([api.systemStatus(), api.logs()])
    setStatus(st)
    setLogs(lg.logs)
    const cfg = st.watchtower_config || {}
    setRefreshSec(cfg.news_refresh_seconds ?? 300)
    setPriceZ(cfg.price_zscore_threshold ?? 2.0)
    setVolZ(cfg.volume_zscore_threshold ?? 2.0)
  }, [])

  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const saveConfig = async () => {
    try {
      await api.updateSettings({
        news_refresh_seconds: Number(refreshSec),
        price_zscore_threshold: Number(priceZ),
        volume_zscore_threshold: Number(volZ),
      })
      onToast('Watchtower & News refresh settings saved.')
      load()
    } catch (e: any) {
      onToast(e.message, 'error')
    }
  }

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = authMode === 'login' ? await api.login(email, password) : await api.register(email, password, fullName)
      setToken(res.access_token)
      onUserChange(res.user)
      setEmail('')
      setPassword('')
      setFullName('')
      onToast(`Signed in as ${res.user.email}`)
    } catch (err: any) {
      onToast(err.message, 'error')
    }
  }

  const logout = () => {
    setToken(null)
    onUserChange(null)
    onToast('Signed out.')
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Authentication */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-cyanx-400" />
            Account & Authentication
          </h3>
          {user ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" /> Authenticated
                </div>
                <div className="text-white mt-1 font-medium">{user.full_name || user.email}</div>
                <div className="text-slate-400">{user.email} · Role: {user.role}</div>
              </div>
              <button onClick={logout} className="inline-flex items-center gap-2 rounded-xl border border-navy-600 bg-navy-900 hover:border-rose-500/50 px-4 py-2 text-xs text-slate-200">
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            </div>
          ) : (
            <form onSubmit={handleAuth} className="space-y-3">
              <div className="flex rounded-xl border border-navy-700 bg-navy-900 p-1 text-xs w-fit">
                <button type="button" onClick={() => setAuthMode('login')} className={`rounded-lg px-3 py-1 ${authMode === 'login' ? 'bg-electric-600 text-white' : 'text-slate-400'}`}>
                  Sign In
                </button>
                <button type="button" onClick={() => setAuthMode('register')} className={`rounded-lg px-3 py-1 ${authMode === 'register' ? 'bg-electric-600 text-white' : 'text-slate-400'}`}>
                  Register
                </button>
              </div>
              {authMode === 'register' && (
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full Name" className="w-full rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white" />
              )}
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="w-full rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white" />
              <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 6 chars)" className="w-full rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white" />
              <button type="submit" className="rounded-xl bg-electric-600 hover:bg-electric-500 px-4 py-2 text-xs font-semibold text-white">
                {authMode === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            </form>
          )}
        </div>

        {/* Monitoring Config */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <SettingsIcon className="h-4 w-4 text-electric-400" />
            Watchtower & News Ingestion Preferences
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400">News Refresh (sec)</span>
              <input type="number" min={60} max={3600} value={refreshSec} onChange={(e) => setRefreshSec(Number(e.target.value))} className="w-full rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-white font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Price Z-score (σ)</span>
              <input type="number" step="0.1" min={0.5} max={6} value={priceZ} onChange={(e) => setPriceZ(Number(e.target.value))} className="w-full rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-white font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Volume Z-score (σ)</span>
              <input type="number" step="0.1" min={0.5} max={6} value={volZ} onChange={(e) => setVolZ(Number(e.target.value))} className="w-full rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-white font-mono" />
            </label>
          </div>
          <button onClick={saveConfig} className="rounded-xl bg-electric-600 hover:bg-electric-500 px-4 py-2 text-xs font-semibold text-white">
            Save Configuration
          </button>
          {status && (
            <div className="text-[11px] text-slate-400 pt-2 border-t border-navy-800 space-y-1">
              <div><strong>AI Engine:</strong> {status.ai_provider.status}</div>
              <div><strong>Database:</strong> {status.database.active_engine}</div>
            </div>
          )}
        </div>
      </div>

      {/* External Integration Transparency Table */}
      {status && (
        <div className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2 mb-3">
            <Server className="h-4 w-4 text-violetx-400" />
            External Integration & Provider Status
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-400 border-b border-navy-700/70">
                  <th className="text-left py-2 pr-3">Integration</th>
                  <th className="text-left py-2">Honest Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800/70">
                {status.external_integrations.map((intg: any) => (
                  <tr key={intg.name}>
                    <td className="py-2 pr-3 text-slate-200">{intg.name}</td>
                    <td className="py-2 font-mono text-[11px] text-cyanx-300">{intg.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* System Logs */}
      <div className="glass-panel rounded-2xl p-5">
        <h3 className="text-sm font-semibold text-white mb-3">Recent Ingestion & Watchtower Logs</h3>
        <div className="space-y-1.5 max-h-56 overflow-auto font-mono text-[11px]">
          {logs.length === 0 ? (
            <div className="text-slate-500">No events logged yet.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="rounded-lg bg-navy-900/70 px-3 py-1.5 flex flex-wrap gap-2">
                <span className="text-slate-500">{formatTime(l.created_at)}</span>
                <span className={l.level === 'ERROR' ? 'text-rose-400' : l.level === 'WARNING' ? 'text-amber-400' : 'text-emerald-400'}>[{l.level}]</span>
                <span className="text-cyanx-400">{l.component}:</span>
                <span className="text-slate-200">{l.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
