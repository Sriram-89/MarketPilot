import { useCallback, useEffect, useState } from 'react'
import { Bookmark, Plus, X } from 'lucide-react'
import { api } from '../api'
import type { Watchlist } from '../types'

const SYMBOLS = ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'BHARTIARTL', 'ITC', 'LT', 'TATAMOTORS', 'SUNPHARMA', 'WIPRO', 'AXISBANK', 'MARUTI', 'HCLTECH', 'ADANIENT']

export function WatchlistsPage({ onToast }: { onToast: (msg: string, t?: 'success' | 'error') => void }) {
  const [lists, setLists] = useState<Watchlist[]>([])
  const [newName, setNewName] = useState('')
  const [addSym, setAddSym] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const res = await api.watchlists()
    setLists(res.watchlists)
  }, [])

  useEffect(() => {
    load().catch(() => {})
  }, [load])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    try {
      await api.createWatchlist(newName.trim(), 'Custom Watchtower monitoring list')
      setNewName('')
      onToast('Watchlist created.')
      load()
    } catch (err: any) {
      onToast(err.message, 'error')
    }
  }

  const addSymbol = async (wlId: string) => {
    const sym = addSym[wlId] || 'RELIANCE'
    try {
      await api.addWatchlistItem(wlId, sym)
      onToast(`Added ${sym} to watchlist.`)
      load()
    } catch (err: any) {
      onToast(err.message, 'error')
    }
  }

  const removeSymbol = async (wlId: string, sym: string) => {
    await api.removeWatchlistItem(wlId, sym)
    onToast(`Removed ${sym}.`)
    load()
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Bookmark className="h-5 w-5 text-cyanx-400" />
            Custom Watchlists
          </h2>
          <p className="text-xs text-slate-400 mt-1">Organize NSE/BSE symbols monitored by the Autonomous Market Watchtower.</p>
        </div>
        <form onSubmit={create} className="flex gap-2">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New watchlist name..."
            className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white focus:outline-none focus:border-electric-500"
          />
          <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-electric-600 hover:bg-electric-500 px-4 py-2 text-xs font-semibold text-white">
            <Plus className="h-4 w-4" /> Create
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {lists.map((wl) => (
          <div key={wl.id} className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">{wl.name}</h3>
                <p className="text-xs text-slate-400">{wl.description}</p>
              </div>
              {wl.is_default && (
                <span className="rounded-full bg-electric-500/15 border border-electric-500/35 px-2 py-0.5 text-[10px] font-mono text-electric-300">
                  DEFAULT
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {wl.items.length === 0 ? (
                <span className="text-xs text-slate-500">No symbols added yet.</span>
              ) : (
                wl.items.map((it) => (
                  <span
                    key={it.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-navy-600 bg-navy-900 px-2.5 py-1 text-xs font-mono text-white"
                  >
                    {it.symbol}
                    <button onClick={() => removeSymbol(wl.id, it.symbol)} className="text-slate-500 hover:text-rose-400">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))
              )}
            </div>
            <div className="flex gap-2 pt-2 border-t border-navy-800">
              <select
                value={addSym[wl.id] || 'RELIANCE'}
                onChange={(e) => setAddSym((prev) => ({ ...prev, [wl.id]: e.target.value }))}
                className="flex-1 rounded-xl border border-navy-600 bg-navy-900 px-3 py-1.5 text-xs text-white"
              >
                {SYMBOLS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <button
                onClick={() => addSymbol(wl.id)}
                className="rounded-xl border border-cyanx-500/40 bg-cyanx-500/15 hover:bg-cyanx-500/25 px-3 py-1.5 text-xs font-medium text-cyanx-300"
              >
                + Add Symbol
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
