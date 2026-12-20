-- ==============================================================================
-- MARKETPILOT — Supabase PostgreSQL Schema with Row Level Security (RLS)
-- Apply in Supabase SQL Editor when migrating from local SQLite to Supabase.
-- ==============================================================================

create extension if not exists "pgcrypto";

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role text not null default 'analyst' check (role in ('analyst', 'researcher', 'student', 'admin')),
  preferences jsonb not null default '{"theme": "dark", "news_refresh_seconds": 300, "zscore_threshold": 2.0, "data_mode": "auto"}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
create policy "Users can view own profile" on public.profiles for select using (auth.uid() = id);
create policy "Users can update own profile" on public.profiles for update using (auth.uid() = id);

-- 2. Custom Watchlists
create table if not exists public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.watchlist_items (
  id uuid primary key default gen_random_uuid(),
  watchlist_id uuid not null references public.watchlists(id) on delete cascade,
  symbol text not null,
  exchange text not null default 'NSE' check (exchange in ('NSE', 'BSE')),
  price_zscore_threshold double precision,
  volume_zscore_threshold double precision,
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique(watchlist_id, symbol)
);

alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;
create policy "Users manage own watchlists" on public.watchlists for all using (auth.uid() = user_id);
create policy "Users manage own watchlist items" on public.watchlist_items for all using (
  exists (select 1 from public.watchlists w where w.id = watchlist_id and w.user_id = auth.uid())
);

-- 3. News Source Configurations & Ingestion Health
create table if not exists public.news_sources (
  id text primary key,
  name text not null,
  source_type text not null check (source_type in ('financial_rss', 'official_rbi', 'official_sebi', 'official_exchange', 'cybersecurity', 'macro')),
  url text not null,
  enabled boolean not null default true,
  refresh_interval_seconds integer not null default 300,
  access_note text not null default 'Public feed',
  status text not null default 'UNKNOWN' check (status in ('LIVE', 'DELAYED', 'HISTORICAL', 'DEMO', 'ERROR', 'UNAVAILABLE', 'UNKNOWN')),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  items_fetched integer not null default 0
);

-- 4. News Records (Deduplicated by canonical URL & content fingerprint)
create table if not exists public.news_articles (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references public.news_sources(id),
  source_name text not null,
  title text not null,
  summary text not null default '',
  canonical_url text not null unique,
  content_hash text not null unique,
  category text not null check (category in ('Earnings', 'Macro', 'Regulation', 'Cybersecurity', 'Corporate Action', 'Sector', 'Market')),
  sentiment text not null check (sentiment in ('POSITIVE', 'NEGATIVE', 'NEUTRAL')),
  sentiment_score double precision not null default 0,
  relevance_score double precision not null default 0.5,
  confidence double precision not null default 0.65,
  companies jsonb not null default '[]'::jsonb,
  symbols jsonb not null default '[]'::jsonb,
  sectors jsonb not null default '[]'::jsonb,
  confirmed_fact text not null default '',
  ai_interpretation text not null default '',
  hypothesis text not null default '',
  published_at timestamptz not null,
  ingested_at timestamptz not null default now(),
  last_refresh_at timestamptz not null default now(),
  data_mode text not null check (data_mode in ('LIVE', 'DELAYED', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  is_replay boolean not null default false
);

create index if not exists idx_news_published_at on public.news_articles(published_at desc);
create index if not exists idx_news_category on public.news_articles(category);

-- 5. Market Alerts (Autonomous Watchtower)
create table if not exists public.market_alerts (
  id uuid primary key default gen_random_uuid(),
  symbol text not null,
  company_name text not null,
  sector text not null,
  alert_type text not null,
  severity text not null check (severity in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  title text not null,
  explanation text not null,
  metrics jsonb not null default '{}'::jsonb,
  data_mode text not null check (data_mode in ('LIVE', 'DELAYED', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  source text not null,
  detected_at timestamptz not null default now(),
  status text not null default 'OPEN' check (status in ('OPEN', 'INVESTIGATING', 'RESOLVED', 'DISMISSED')),
  investigation_id uuid
);

-- 6. Investigations (Multi-Agent Engine)
create table if not exists public.investigations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  alert_id uuid references public.market_alerts(id) on delete set null,
  symbol text not null,
  company_name text not null,
  sector text not null,
  trigger_type text not null check (trigger_type in ('AUTO_ALERT', 'MANUAL', 'HISTORICAL_REPLAY')),
  status text not null check (status in ('RUNNING', 'COMPLETED', 'FAILED')),
  confidence_level text not null default 'MEDIUM',
  summary_headline text not null,
  report jsonb not null default '{}'::jsonb,
  agent_traces jsonb not null default '[]'::jsonb,
  evidence_items jsonb not null default '[]'::jsonb,
  data_mode text not null check (data_mode in ('LIVE', 'DELAYED', 'HISTORICAL', 'DEMO', 'UNAVAILABLE')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 7. Hypothetical Portfolios
create table if not exists public.portfolio_holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  exchange text not null default 'NSE',
  quantity double precision not null check (quantity > 0),
  avg_buy_price double precision not null check (avg_buy_price >= 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.portfolio_holdings enable row level security;
create policy "Users manage own holdings" on public.portfolio_holdings for all using (auth.uid() = user_id);

-- Public read policies for shared intelligence tables (authenticated users)
alter table public.news_sources enable row level security;
alter table public.news_articles enable row level security;
alter table public.market_alerts enable row level security;
alter table public.investigations enable row level security;

create policy "Authenticated read news sources" on public.news_sources for select to authenticated using (true);
create policy "Authenticated read news articles" on public.news_articles for select to authenticated using (true);
create policy "Authenticated read market alerts" on public.market_alerts for select to authenticated using (true);
create policy "Read public or own investigations" on public.investigations for select to authenticated using (user_id is null or auth.uid() = user_id);
create policy "Insert own investigations" on public.investigations for insert to authenticated with check (user_id = auth.uid());
