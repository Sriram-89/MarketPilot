import json
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from app.config import get_settings

_lock = threading.RLock()


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_connection() -> sqlite3.Connection:
    settings = get_settings()
    conn = sqlite3.connect(str(settings.resolved_db_path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    with _lock:
        conn = get_connection()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def init_db() -> None:
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                full_name TEXT NOT NULL DEFAULT '',
                role TEXT NOT NULL DEFAULT 'analyst',
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                preferences_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watchlists (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                is_default INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watchlist_items (
                id TEXT PRIMARY KEY,
                watchlist_id TEXT NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
                symbol TEXT NOT NULL,
                exchange TEXT NOT NULL DEFAULT 'NSE',
                price_zscore_threshold REAL,
                volume_zscore_threshold REAL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                UNIQUE(watchlist_id, symbol)
            );

            CREATE TABLE IF NOT EXISTS news_sources (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                source_type TEXT NOT NULL,
                url TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                refresh_interval_seconds INTEGER NOT NULL DEFAULT 300,
                access_note TEXT NOT NULL DEFAULT 'Public RSS feed',
                status TEXT NOT NULL DEFAULT 'UNKNOWN',
                last_attempt_at TEXT,
                last_success_at TEXT,
                last_error TEXT,
                items_fetched INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS news_articles (
                id TEXT PRIMARY KEY,
                source_id TEXT NOT NULL REFERENCES news_sources(id),
                source_name TEXT NOT NULL,
                title TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                raw_description TEXT NOT NULL DEFAULT '',
                canonical_url TEXT UNIQUE NOT NULL,
                content_hash TEXT UNIQUE NOT NULL,
                category TEXT NOT NULL,
                sentiment TEXT NOT NULL,
                sentiment_score REAL NOT NULL DEFAULT 0.0,
                relevance_score REAL NOT NULL DEFAULT 0.5,
                confidence REAL NOT NULL DEFAULT 0.65,
                companies_json TEXT NOT NULL DEFAULT '[]',
                symbols_json TEXT NOT NULL DEFAULT '[]',
                sectors_json TEXT NOT NULL DEFAULT '[]',
                confirmed_fact TEXT NOT NULL DEFAULT '',
                ai_interpretation TEXT NOT NULL DEFAULT '',
                hypothesis TEXT NOT NULL DEFAULT '',
                implications TEXT NOT NULL DEFAULT '',
                analysis_mode TEXT NOT NULL DEFAULT 'DETERMINISTIC',
                published_at TEXT NOT NULL,
                ingested_at TEXT NOT NULL,
                last_refresh_at TEXT NOT NULL,
                data_mode TEXT NOT NULL,
                is_replay INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_news_published ON news_articles(published_at DESC);
            CREATE INDEX IF NOT EXISTS idx_news_category ON news_articles(category);
            CREATE INDEX IF NOT EXISTS idx_news_replay ON news_articles(is_replay);

            CREATE TABLE IF NOT EXISTS market_alerts (
                id TEXT PRIMARY KEY,
                symbol TEXT NOT NULL,
                company_name TEXT NOT NULL,
                sector TEXT NOT NULL,
                alert_type TEXT NOT NULL,
                severity TEXT NOT NULL,
                title TEXT NOT NULL,
                explanation TEXT NOT NULL,
                metrics_json TEXT NOT NULL DEFAULT '{}',
                data_mode TEXT NOT NULL,
                source TEXT NOT NULL,
                detected_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'OPEN',
                investigation_id TEXT,
                is_replay INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_alerts_detected ON market_alerts(detected_at DESC);
            CREATE INDEX IF NOT EXISTS idx_alerts_symbol ON market_alerts(symbol);

            CREATE TABLE IF NOT EXISTS investigations (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                alert_id TEXT REFERENCES market_alerts(id) ON DELETE SET NULL,
                symbol TEXT NOT NULL,
                company_name TEXT NOT NULL,
                sector TEXT NOT NULL,
                trigger_type TEXT NOT NULL,
                status TEXT NOT NULL,
                confidence_level TEXT NOT NULL,
                summary_headline TEXT NOT NULL,
                report_json TEXT NOT NULL DEFAULT '{}',
                agent_traces_json TEXT NOT NULL DEFAULT '[]',
                evidence_items_json TEXT NOT NULL DEFAULT '[]',
                data_mode TEXT NOT NULL,
                is_replay INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_inv_created ON investigations(created_at DESC);

            CREATE TABLE IF NOT EXISTS portfolio_holdings (
                id TEXT PRIMARY KEY,
                user_id TEXT,
                symbol TEXT NOT NULL,
                exchange TEXT NOT NULL DEFAULT 'NSE',
                quantity REAL NOT NULL,
                avg_buy_price REAL NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS ingestion_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                component TEXT NOT NULL,
                level TEXT NOT NULL,
                message TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );
            """
        )


def log_event(component: str, level: str, message: str, details: dict[str, Any] | None = None) -> None:
    try:
        with db_session() as conn:
            conn.execute(
                "INSERT INTO ingestion_logs (component, level, message, details_json, created_at) VALUES (?, ?, ?, ?, ?)",
                (component, level, message, json.dumps(details or {}), utc_now_iso()),
            )
    except Exception:
        pass


def get_app_setting(key: str, default: Any) -> Any:
    with db_session() as conn:
        row = conn.execute("SELECT value_json FROM app_settings WHERE key = ?", (key,)).fetchone()
        if not row:
            return default
        try:
            return json.loads(row["value_json"])
        except Exception:
            return default


def set_app_setting(key: str, value: Any) -> None:
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO app_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            """,
            (key, json.dumps(value), utc_now_iso()),
        )
