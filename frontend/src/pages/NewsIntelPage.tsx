import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Newspaper, RefreshCw, Search } from 'lucide-react'
import { api } from '../api'
import { ProvenanceBadge, SentimentBadge, formatTime } from '../components/Badges'
import type { NewsArticle, NewsSource } from '../types'

interface Props {
  replayMode: boolean
  onToast: (msg: string, type?: 'success' | 'error') => void
}

const CATEGORIES = ['ALL', 'Earnings', 'Macro', 'Regulation', 'Cybersecurity', 'Corporate Action', 'Sector', 'Market']
const SENTIMENTS = ['ALL', 'POSITIVE', 'NEGATIVE', 'NEUTRAL']

export function NewsIntelPage({ replayMode, onToast }: Props) {
  const [articles, setArticles] = useState<NewsArticle[]>([])
  const [sources, setSources] = useState<NewsSource[]>([])
  const [lastRefresh, setLastRefresh] = useState<string | null>(null)
  const [category, setCategory] = useState('ALL')
  const [sentiment, setSentiment] = useState('ALL')
  const [sourceId, setSourceId] = useState('ALL')
  const [search, setSearch] = useState('')
  const [ticker, setTicker] = useState('')
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.news({
        replay: replayMode,
        category,
        sentiment,
        source_id: sourceId,
        symbol: ticker.trim() || undefined,
        search: search.trim() || undefined,
      })
      setArticles(res.articles)
      setSources(res.sources)
      setLastRefresh(res.last_refresh_at)
    } catch (e: any) {
      onToast(e.message || 'Failed to load news', 'error')
    } finally {
      setLoading(false)
    }
  }, [replayMode, category, sentiment, sourceId, ticker, search, onToast])

  useEffect(() => {
    load()
  }, [load])

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      const res = await api.refreshNews()
      onToast(`Feed refresh completed: ${res.inserted} new article(s) ingested, ${res.duplicates_skipped} duplicates skipped.`)
      await load()
    } catch (e: any) {
      onToast(e.message || 'Live feed refresh failed', 'error')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Newspaper className="h-5 w-5 text-cyanx-400" />
            {replayMode ? 'News Intelligence — Historical Replay Archive' : 'Live News Intelligence'}
            <ProvenanceBadge mode={replayMode ? 'HISTORICAL' : articles.some((a) => a.data_mode === 'LIVE') ? 'LIVE' : 'DELAYED'} compact />
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Official RSS feeds (ET, Mint, BS, RBI, SEBI, CERT-In, cybersecurity advisories) with canonical URL + content hash deduplication.
            Last successful refresh: <span className="text-slate-200 font-mono">{formatTime(lastRefresh)}</span>
          </p>
        </div>
        {!replayMode && (
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-electric-600 hover:bg-electric-500 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Fetching Feeds...' : 'Refresh Live Feeds'}
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="glass-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search headlines..."
            className="w-full rounded-xl border border-navy-600 bg-navy-900 pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-electric-500"
          />
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white">
          {CATEGORIES.map((c) => <option key={c} value={c}>{c === 'ALL' ? 'All Categories' : c}</option>)}
        </select>
        <select value={sentiment} onChange={(e) => setSentiment(e.target.value)} className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white">
          {SENTIMENTS.map((s) => <option key={s} value={s}>{s === 'ALL' ? 'All Sentiments' : s}</option>)}
        </select>
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs text-white">
          <option value="ALL">All Sources</option>
          {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input
          value={ticker}
          onChange={(e) => setTicker(e.target.value.toUpperCase())}
          placeholder="Ticker (e.g. HDFCBANK)"
          className="rounded-xl border border-navy-600 bg-navy-900 px-3 py-2 text-xs font-mono text-white uppercase focus:outline-none focus:border-electric-500"
        />
      </div>

      {/* Article Feed */}
      <div className="space-y-3">
        {loading ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">Loading intelligence feed...</div>
        ) : articles.length === 0 ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-400 space-y-2">
            <p>No live articles match the current filters.</p>
            {!replayMode && (
              <p className="text-slate-500">
                Click &ldquo;Refresh Live Feeds&rdquo; above to fetch real RSS feeds, or toggle &ldquo;Historical Replay&rdquo; in the top header to inspect archived hackathon replay evidence.
              </p>
            )}
          </div>
        ) : (
          articles.map((art) => {
            const expanded = expandedId === art.id
            return (
              <div key={art.id} className="glass-panel rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-navy-800 border border-navy-600 px-2 py-0.5 text-[10px] font-medium text-cyanx-300">
                      {art.category}
                    </span>
                    <SentimentBadge sentiment={art.sentiment} />
                    {art.symbols.map((sym) => (
                      <span key={sym} className="rounded bg-electric-500/15 border border-electric-500/30 px-1.5 py-0.5 text-[10px] font-mono text-electric-300">
                        {sym}
                      </span>
                    ))}
                  </div>
                  <ProvenanceBadge mode={art.data_mode} compact />
                </div>

                <a
                  href={art.canonical_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-sm font-semibold text-white hover:text-cyanx-300 transition"
                >
                  {art.title} <ExternalLink className="inline h-3.5 w-3.5 ml-1 opacity-70" />
                </a>

                <p className="text-xs text-slate-300 leading-relaxed">{art.summary}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                  <span>{art.source_name} · Published {formatTime(art.published_at)}</span>
                  <button
                    onClick={() => setExpandedId(expanded ? null : art.id)}
                    className="text-cyanx-400 hover:underline font-medium"
                  >
                    {expanded ? 'Hide Fact / Hypothesis Split' : 'Inspect Fact / Interpretation / Hypothesis'}
                  </button>
                </div>

                {expanded && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-navy-700/70 text-[11px]">
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3">
                      <div className="font-semibold text-emerald-300 uppercase mb-1">Confirmed Fact</div>
                      <p className="text-slate-200">{art.confirmed_fact}</p>
                    </div>
                    <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/25 p-3">
                      <div className="font-semibold text-cyan-300 uppercase mb-1">AI Interpretation</div>
                      <p className="text-slate-200">{art.ai_interpretation}</p>
                    </div>
                    <div className="rounded-xl bg-violet-500/10 border border-violet-500/25 p-3">
                      <div className="font-semibold text-violet-300 uppercase mb-1">Hypothesis (Non-Causal)</div>
                      <p className="text-slate-200">{art.hypothesis}</p>
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Source Ingestion Health */}
      <div className="glass-panel rounded-2xl p-5">
        <h3 className="text-sm font-semibold text-white mb-3">News Source Ingestion Health</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-400 border-b border-navy-700/70">
                <th className="text-left py-2 pr-3">Source</th>
                <th className="text-left py-2 pr-3">Type</th>
                <th className="text-center py-2 pr-3">Status</th>
                <th className="text-right py-2 pr-3">Fetched</th>
                <th className="text-left py-2 pr-3">Last Success</th>
                <th className="text-left py-2">Access / Error Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-800/70">
              {sources.map((s) => (
                <tr key={s.id}>
                  <td className="py-2 pr-3 font-medium text-white">{s.name}</td>
                  <td className="py-2 pr-3 font-mono text-[10px] text-slate-400">{s.source_type}</td>
                  <td className="py-2 pr-3 text-center"><ProvenanceBadge mode={s.status} compact /></td>
                  <td className="py-2 pr-3 text-right font-mono">{s.items_fetched}</td>
                  <td className="py-2 pr-3 text-slate-400">{formatTime(s.last_success_at)}</td>
                  <td className="py-2 text-[11px] text-slate-400 max-w-xs truncate" title={s.last_error || s.access_note}>
                    {s.last_error ? <span className="text-rose-300">{s.last_error}</span> : s.access_note}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
