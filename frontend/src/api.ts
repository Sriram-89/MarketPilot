import type {
  CyberAdvisory,
  Investigation,
  MacroIndicator,
  MarketAlert,
  MarketOverview,
  MarketQuote,
  NewsArticle,
  NewsSource,
  PortfolioHolding,
  UserInfo,
  Watchlist,
} from './types'

const TOKEN_KEY = 'marketpilot_token'
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

async function req<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    try {
      const data = await res.json()
      msg = data.detail || data.message || msg
    } catch {
      // keep status text
    }
    throw new Error(msg)
  }
  return res.json() as Promise<T>
}

export const api = {
  systemStatus: () => req<any>('/api/system/status'),
  marketOverview: (replay: boolean, refresh = false) =>
    req<MarketOverview>(`/api/market/overview?replay_mode=${replay}&refresh=${refresh}`),
  marketSeries: (symbol: string, replay: boolean, refresh = false) =>
    req<MarketQuote>(`/api/market/series/${encodeURIComponent(symbol)}?replay_mode=${replay}&refresh=${refresh}`),
  alerts: (replay: boolean) => req<{ alerts: MarketAlert[]; count: number }>(`/api/watchtower/alerts?replay_mode=${replay}`),
  runScan: (payload: {
    replay_mode: boolean
    auto_investigate: boolean
    price_zscore_threshold?: number
    volume_zscore_threshold?: number
    volatility_ratio_threshold?: number
  }) => req<any>('/api/watchtower/scan', { method: 'POST', body: JSON.stringify(payload) }),
  investigations: (replay: boolean) =>
    req<{ investigations: Investigation[]; count: number }>(`/api/investigations?replay_mode=${replay}`),
  runInvestigation: (symbol: string, replay: boolean, question?: string) =>
    req<Investigation>('/api/investigations/run', {
      method: 'POST',
      body: JSON.stringify({ symbol, replay_mode: replay, question }),
    }),
  news: (params: {
    replay: boolean
    category?: string
    source_id?: string
    sentiment?: string
    symbol?: string
    search?: string
  }) => {
    const q = new URLSearchParams({ replay_mode: String(params.replay) })
    if (params.category && params.category !== 'ALL') q.set('category', params.category)
    if (params.source_id && params.source_id !== 'ALL') q.set('source_id', params.source_id)
    if (params.sentiment && params.sentiment !== 'ALL') q.set('sentiment', params.sentiment)
    if (params.symbol) q.set('symbol', params.symbol)
    if (params.search) q.set('search', params.search)
    return req<{ is_replay: boolean; count: number; articles: NewsArticle[]; sources: NewsSource[]; last_refresh_at: string | null }>(
      `/api/news?${q.toString()}`
    )
  },
  refreshNews: () => req<any>('/api/news/refresh', { method: 'POST' }),
  macro: (replay: boolean) =>
    req<{ data_mode: string; note: string; last_retrieval_at: string; indicators: MacroIndicator[]; macro_news: NewsArticle[]; regulatory_news: NewsArticle[] }>(
      `/api/macro?replay_mode=${replay}`
    ),
  cyber: (replay: boolean) =>
    req<{ advisories: CyberAdvisory[]; incident_feed: NewsArticle[]; sector_exposure: any[]; data_mode: string; disclaimer: string }>(
      `/api/cyber?replay_mode=${replay}`
    ),
  businessProfiles: (replay: boolean) =>
    req<{ data_mode: string; sectors: any[]; profiles: any[] }>(`/api/business/profiles?replay_mode=${replay}`),
  askAssistant: (question: string, replay: boolean, symbol?: string) =>
    req<{ answer: string; engine: string; data_mode: string; citations: { title: string; source: string; url: string; mode: string }[]; matched_symbols: string[] }>(
      '/api/assistant/ask',
      { method: 'POST', body: JSON.stringify({ question, replay_mode: replay, symbol }) }
    ),
  portfolio: (replay: boolean) =>
    req<{ holdings: PortfolioHolding[]; summary: any; sector_exposure: { sector: string; value: number; weight_pct: number }[]; disclaimer: string }>(
      `/api/portfolio?replay_mode=${replay}`
    ),
  addHolding: (payload: { symbol: string; quantity: number; avg_buy_price: number; notes?: string }) =>
    req<any>('/api/portfolio/holdings', { method: 'POST', body: JSON.stringify(payload) }),
  deleteHolding: (id: string) => req<any>(`/api/portfolio/holdings/${id}`, { method: 'DELETE' }),
  watchlists: () => req<{ watchlists: Watchlist[] }>('/api/watchlists'),
  createWatchlist: (name: string, description: string) =>
    req<any>('/api/watchlists', { method: 'POST', body: JSON.stringify({ name, description }) }),
  addWatchlistItem: (wlId: string, symbol: string) =>
    req<any>(`/api/watchlists/${wlId}/items`, { method: 'POST', body: JSON.stringify({ symbol }) }),
  removeWatchlistItem: (wlId: string, symbol: string) =>
    req<any>(`/api/watchlists/${wlId}/items/${symbol}`, { method: 'DELETE' }),
  settings: () => req<{ watchtower_config: any }>('/api/settings'),
  updateSettings: (payload: any) => req<{ watchtower_config: any }>('/api/settings', { method: 'PATCH', body: JSON.stringify(payload) }),
  logs: () => req<{ logs: any[] }>('/api/logs?limit=30'),
  login: (email: string, password: string) =>
    req<{ access_token: string; user: UserInfo }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (email: string, password: string, full_name: string) =>
    req<{ access_token: string; user: UserInfo }>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, full_name }) }),
  me: () => req<{ user: UserInfo }>('/api/auth/me'),
}
