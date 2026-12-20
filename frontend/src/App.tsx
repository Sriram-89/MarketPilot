import { useCallback, useEffect, useState } from 'react'
import {
  Bookmark,
  Bot,
  Briefcase,
  Building2,
  FileSearch,
  History,
  LayoutDashboard,
  LineChart,
  Menu,
  Newspaper,
  Radar,
  RefreshCw,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react'
import { api, getToken } from './api'
import { ProvenanceBadge } from './components/Badges'
import { AssistantPage } from './pages/AssistantPage'
import { BusinessPage } from './pages/BusinessPage'
import { CyberPage } from './pages/CyberPage'
import { InvestigationsPage } from './pages/InvestigationsPage'
import { MarketIntelPage } from './pages/MarketIntelPage'
import { NewsIntelPage } from './pages/NewsIntelPage'
import { OverviewPage } from './pages/OverviewPage'
import { PortfolioPage } from './pages/PortfolioPage'
import { SettingsPage } from './pages/SettingsPage'
import { WatchlistsPage } from './pages/WatchlistsPage'
import { WatchtowerPage } from './pages/WatchtowerPage'
import type { Investigation, MarketAlert, MarketOverview, PageId, UserInfo } from './types'

const NAV_ITEMS: { id: PageId; label: string; icon: any }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'watchtower', label: 'Market Watchtower', icon: Radar },
  { id: 'investigations', label: 'Investigations', icon: FileSearch },
  { id: 'market', label: 'Market Intelligence', icon: LineChart },
  { id: 'news', label: 'News Intelligence', icon: Newspaper },
  { id: 'cyber', label: 'Cybersecurity Centre', icon: ShieldAlert },
  { id: 'business', label: 'Business Intelligence', icon: Building2 },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'portfolio', label: 'Portfolio Analysis', icon: Briefcase },
  { id: 'watchlists', label: 'Watchlists', icon: Bookmark },
  { id: 'settings', label: 'Settings', icon: Settings },
]

export default function App() {
  const [page, setPage] = useState<PageId>('overview')
  const [marketSymbol, setMarketSymbol] = useState<string>('NIFTY50')
  const [replayMode, setReplayMode] = useState<boolean>(false) // Defaults to Live/Auto (verified Yahoo v8 + 7 live RSS feeds); Replay Demo toggle available in header
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const [overview, setOverview] = useState<MarketOverview | null>(null)
  const [alerts, setAlerts] = useState<MarketAlert[]>([])
  const [investigations, setInvestigations] = useState<Investigation[]>([])
  const [scanning, setScanning] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [user, setUser] = useState<UserInfo | null>(null)
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 4200)
  }, [])

  const loadCore = useCallback(
    async (forceRefresh = false) => {
      try {
        const [ov, al, inv] = await Promise.all([
          api.marketOverview(replayMode, forceRefresh),
          api.alerts(replayMode),
          api.investigations(replayMode),
        ])
        setOverview(ov)
        setAlerts(al.alerts)
        setInvestigations(inv.investigations)
      } catch (e: any) {
        showToast(e.message || 'Unable to connect to MarketPilot backend API', 'error')
      }
    },
    [replayMode, showToast]
  )

  useEffect(() => {
    loadCore(false)
  }, [loadCore])

  useEffect(() => {
    if (getToken()) {
      api.me().then((r) => setUser(r.user)).catch(() => setUser(null))
    }
  }, [])

  const handleNavigate = (p: PageId, sym?: string) => {
    setPage(p)
    if (sym) setMarketSymbol(sym)
    setSidebarOpen(false)
  }

  const handleRunScan = async () => {
    setScanning(true)
    try {
      const res = await api.runScan({ replay_mode: replayMode, auto_investigate: true })
      showToast(`Watchtower scanned ${res.symbols_scanned} symbols · ${res.anomalies_detected} anomalies detected.`)
      await loadCore(false)
    } catch (e: any) {
      showToast(e.message || 'Watchtower scan failed', 'error')
    } finally {
      setScanning(false)
    }
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    await loadCore(true)
    setRefreshing(false)
    showToast('Market data refreshed.')
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === page)!

  return (
    <div className="min-h-screen bg-[#050914] text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div onClick={() => setSidebarOpen(false)} className="fixed inset-0 bg-black/60 z-40 lg:hidden" />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-64 shrink-0 border-r border-navy-700/70 bg-[#070c1a] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-5 border-b border-navy-800/80 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-electric-500 to-cyanx-500 flex items-center justify-center shadow-lg shadow-blue-500/20">
                <Radar className="h-4.5 w-4.5 text-white" />
              </div>
              <span className="font-extrabold tracking-tight text-white text-base">MARKETPILOT</span>
            </div>
            <p className="text-[10px] text-slate-400 mt-1.5 tracking-wide">Beyond Monitoring. Into Intelligence.</p>
          </div>
          <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = page === item.id
            return (
              <button
                key={item.id}
                onClick={() => handleNavigate(item.id)}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'bg-electric-600/20 text-white border border-electric-500/40'
                    : 'text-slate-400 hover:text-white hover:bg-navy-800/60 border border-transparent'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-cyanx-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="p-4 border-t border-navy-800/80 text-[10px] text-slate-500 space-y-1">
          <div className="font-mono text-slate-400">NSE / BSE · Multi-Agent v1.0</div>
          <div>{user ? `Signed in: ${user.email}` : 'Guest Analyst Session'}</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 border-b border-navy-800/80 bg-[#050914]/85 backdrop-blur-xl px-4 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden text-slate-300 hover:text-white">
              <Menu className="h-5 w-5" />
            </button>
            <div className="truncate">
              <h1 className="text-sm sm:text-base font-bold text-white truncate">{activeNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Explicit Data Mode Toggle */}
            <div className="flex rounded-xl border border-navy-600 bg-navy-900/90 p-0.5 text-[11px]">
              <button
                onClick={() => setReplayMode(false)}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  !replayMode ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                Live / Auto
              </button>
              <button
                onClick={() => setReplayMode(true)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                  replayMode ? 'bg-violet-500/25 text-violet-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                <History className="h-3 w-3" /> Replay Demo
              </button>
            </div>

            <div className="hidden sm:block">
              <ProvenanceBadge mode={replayMode ? 'HISTORICAL' : overview?.data_mode || 'UNKNOWN'} />
            </div>

            <button
              onClick={handleRefresh}
              disabled={refreshing}
              title="Refresh market data"
              className="rounded-xl border border-navy-600 bg-navy-900 hover:border-electric-500/60 p-2 text-slate-300 hover:text-white transition"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          {page === 'overview' && (
            <OverviewPage
              overview={overview}
              alerts={alerts}
              investigations={investigations}
              replayMode={replayMode}
              onNavigate={handleNavigate}
              onRunScan={handleRunScan}
              scanning={scanning}
            />
          )}
          {page === 'watchtower' && (
            <WatchtowerPage
              alerts={alerts}
              replayMode={replayMode}
              onRefreshAll={() => loadCore(false)}
              onNavigate={handleNavigate}
              onToast={showToast}
            />
          )}
          {page === 'investigations' && (
            <InvestigationsPage
              investigations={investigations}
              replayMode={replayMode}
              onRefreshAll={() => loadCore(false)}
              onToast={showToast}
            />
          )}
          {page === 'market' && (
            <MarketIntelPage overview={overview} initialSymbol={marketSymbol} replayMode={replayMode} />
          )}
          {page === 'news' && <NewsIntelPage replayMode={replayMode} onToast={showToast} />}
          {page === 'cyber' && <CyberPage replayMode={replayMode} />}
          {page === 'business' && <BusinessPage replayMode={replayMode} onNavigate={handleNavigate} />}
          {page === 'assistant' && <AssistantPage replayMode={replayMode} />}
          {page === 'portfolio' && <PortfolioPage replayMode={replayMode} onToast={showToast} />}
          {page === 'watchlists' && <WatchlistsPage onToast={showToast} />}
          {page === 'settings' && <SettingsPage user={user} onUserChange={setUser} onToast={showToast} />}
        </main>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-2xl ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/50 text-rose-200'
              : 'bg-navy-800/95 border-cyanx-500/50 text-cyanx-100'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  )
}
