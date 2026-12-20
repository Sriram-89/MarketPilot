export type DataMode = 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'DEMO' | 'ERROR' | 'UNAVAILABLE' | 'UNKNOWN'

export type PageId =
  | 'overview'
  | 'watchtower'
  | 'investigations'
  | 'market'
  | 'news'
  | 'cyber'
  | 'business'
  | 'assistant'
  | 'portfolio'
  | 'watchlists'
  | 'settings'

export interface HistoryPoint {
  date: string
  timestamp: string
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface MarketQuote {
  symbol: string
  yf_symbol?: string
  bse_code?: string | null
  name: string
  exchange: string
  sector: string
  industry?: string
  is_index?: boolean
  price: number
  previous_close: number
  open: number
  high: number
  low: number
  change: number
  change_pct: number
  volume: number
  avg_volume_20d: number
  range_high: number
  range_low: number
  pe_ratio?: number | null
  market_cap_cr?: number | null
  risk_factors?: string[]
  observed_at: string
  ingested_at: string
  last_refresh_at: string
  source: string
  data_mode: DataMode
  provider_status: string
  is_replay?: boolean
  sparkline?: HistoryPoint[]
  history?: HistoryPoint[]
}

export interface SectorSummary {
  sector: string
  avg_change_pct: number
  stock_count: number
  advancers: number
  decliners: number
}

export interface MarketOverview {
  data_mode: DataMode
  is_replay: boolean
  provider_status: string
  last_refresh_at: string
  indices: MarketQuote[]
  stocks: MarketQuote[]
  sectors: SectorSummary[]
}

export interface AnomalyMetrics {
  latest_return_pct?: number
  baseline_mean_return_pct?: number
  baseline_std_return_pct?: number
  price_zscore?: number
  latest_volume?: number
  avg_volume_20d?: number
  volume_ratio?: number
  volume_zscore?: number
  recent_volatility_5d?: number
  baseline_volatility_30d?: number
  volatility_ratio?: number
  isolation_forest_score?: number
  isolation_forest_outlier?: boolean
  intraday_range_pct?: number
  composite_score?: number
}

export interface MarketAlert {
  id: string
  symbol: string
  company_name: string
  sector: string
  alert_type: string
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
  title: string
  explanation: string
  metrics: AnomalyMetrics
  data_mode: DataMode
  source: string
  detected_at: string
  status: string
  investigation_id?: string | null
  is_replay: boolean
}

export interface AgentTrace {
  agent: string
  role: string
  status: string
  summary: string
  findings: string[]
  data_mode: DataMode
  executed_at: string
}

export interface EvidenceItem {
  id: string
  type: string
  headline: string
  source_name: string
  published_at: string
  url: string
  summary: string
  category: string
  sentiment: string
  company_association: string
  relevance_explanation: string
  evidence_classification: string
  data_mode: DataMode
}

export interface Investigation {
  id: string
  alert_id?: string | null
  symbol: string
  company_name: string
  sector: string
  trigger_type: string
  status: string
  confidence_level: string
  summary_headline: string
  report: {
    what_happened: string
    why_flagged: string
    historical_behavior: string
    relevant_developments: string[]
    verified_facts: string[]
    source_reported_claims: string[]
    ai_inferences: string[]
    ai_hypotheses: string[]
    alternative_explanations: string[]
    affected_entities: string[]
    affected_sectors: string[]
    conflict_check: string
    uncertainties: string[]
    user_question?: string | null
    metrics: AnomalyMetrics
    ai_engine: string
  }
  agent_traces: AgentTrace[]
  evidence_items: EvidenceItem[]
  data_mode: DataMode
  is_replay: boolean
  created_at: string
  completed_at?: string
}

export interface NewsSource {
  id: string
  name: string
  source_type: string
  url: string
  enabled: boolean
  refresh_interval_seconds: number
  access_note: string
  status: DataMode
  last_attempt_at?: string | null
  last_success_at?: string | null
  last_error?: string | null
  items_fetched: number
}

export interface NewsArticle {
  id: string
  source_id: string
  source_name: string
  title: string
  summary: string
  canonical_url: string
  category: string
  sentiment: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL'
  sentiment_score: number
  relevance_score: number
  confidence: number
  companies: string[]
  symbols: string[]
  sectors: string[]
  confirmed_fact: string
  ai_interpretation: string
  hypothesis: string
  implications: string
  analysis_mode: string
  published_at: string
  ingested_at: string
  last_refresh_at: string
  data_mode: DataMode
  is_replay: boolean
}

export interface MacroIndicator {
  id: string
  name: string
  value: number | null
  previous_value: number | null
  unit: string
  reference_period: string
  publication_date: string | null
  status_label: string
  is_provisional: boolean
  source: string
  source_url: string
  impact_sectors: string[]
  commentary: string
  data_mode: DataMode
  last_retrieval_at: string
}

export interface CyberAdvisory {
  id: string
  title: string
  severity: string
  verification: string
  category: string
  source: string
  source_url: string
  summary: string
  affected_sectors: string[]
  risk_note: string
}

export interface PortfolioHolding {
  id: string
  symbol: string
  name: string
  sector: string
  exchange: string
  quantity: number
  avg_buy_price: number
  current_price: number
  invested_value: number
  current_value: number
  pnl: number
  pnl_pct: number
  day_change_pct: number
  weight_pct: number
  notes: string
  data_mode: DataMode
}

export interface Watchlist {
  id: string
  name: string
  description: string
  is_default: boolean
  items: { id: string; symbol: string; exchange: string; notes: string; price_zscore_threshold?: number; volume_zscore_threshold?: number }[]
}

export interface UserInfo {
  id: string
  email: string
  full_name: string
  role: string
}
