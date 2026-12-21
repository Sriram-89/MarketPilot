"""
MARKETPILOT — FastAPI Backend Application
Autonomous AI Financial Market Intelligence & Investigation Platform
"""

import asyncio
import json
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from app.agents.orchestrator import (
    answer_assistant_question,
    get_investigation,
    list_investigations,
    run_investigation_sync,
    run_watchtower_scan,
)
from app.auth import create_access_token, create_user, get_current_user, get_optional_user, verify_password
from app.config import get_settings
from app.db import db_session, get_app_setting, init_db, log_event, set_app_setting, utc_now_iso
from app.reference_data import INDEX_REGISTRY, SECTORS, STOCK_MAP, STOCK_REGISTRY
from app.services.ai_provider import ai_provider
from app.services.cyber_service import get_cyber_intelligence
from app.services.macro_data import get_macro_overview
from app.services.market_data import market_data_service
from app.services.news_engine import get_news_sources, query_news, refresh_all_news_sources, seed_news_sources_and_replay

_scheduler_task: asyncio.Task[None] | None = None


def _seed_defaults() -> None:
    seed_news_sources_and_replay()
    with db_session() as conn:
        wl_count = conn.execute("SELECT COUNT(*) AS c FROM watchlists").fetchone()["c"]
        if wl_count == 0:
            wl_id = str(uuid.uuid4())
            now = utc_now_iso()
            conn.execute(
                "INSERT INTO watchlists (id, user_id, name, description, is_default, created_at, updated_at) VALUES (?, NULL, ?, ?, 1, ?, ?)",
                (wl_id, "Core NSE Watchlist", "Primary large-cap Indian equities monitored by Watchtower.", now, now),
            )
            for sym in ["RELIANCE", "TCS", "HDFCBANK", "INFY", "ICICIBANK", "SBIN", "TATAMOTORS", "ADANIENT"]:
                conn.execute(
                    "INSERT OR IGNORE INTO watchlist_items (id, watchlist_id, symbol, exchange, created_at) VALUES (?, ?, ?, 'NSE', ?)",
                    (str(uuid.uuid4()), wl_id, sym, now),
                )

        pf_count = conn.execute("SELECT COUNT(*) AS c FROM portfolio_holdings").fetchone()["c"]
        if pf_count == 0:
            now = utc_now_iso()
            defaults = [
                ("HDFCBANK", 25, 1680.0, "Sample banking allocation"),
                ("TCS", 12, 3920.0, "Sample IT services allocation"),
                ("RELIANCE", 20, 1245.0, "Sample energy/telecom allocation"),
                ("SUNPHARMA", 15, 1740.0, "Sample pharma allocation"),
            ]
            for sym, qty, avg_p, note in defaults:
                conn.execute(
                    "INSERT INTO portfolio_holdings (id, user_id, symbol, exchange, quantity, avg_buy_price, notes, created_at, updated_at) VALUES (?, NULL, ?, 'NSE', ?, ?, ?, ?, ?)",
                    (str(uuid.uuid4()), sym, qty, avg_p, note, now, now),
                )

        # Ensure Historical Replay demonstration scenario has been populated once (is_replay=1)
        rep_count = conn.execute("SELECT COUNT(*) AS c FROM market_alerts WHERE is_replay = 1").fetchone()["c"]
    if rep_count == 0:
        run_watchtower_scan(
            symbols=["HDFCBANK", "TCS", "TATAMOTORS", "ADANIENT", "RELIANCE", "INFY"],
            replay_mode=True,
            auto_investigate=True,
            price_z_threshold=1.8,
            volume_z_threshold=1.8,
            volatility_ratio_threshold=1.4,
        )


async def _background_scheduler() -> None:
    settings = get_settings()
    # Gentle initial live fetch attempt shortly after boot
    await asyncio.sleep(2)
    while True:
        try:
            cfg = get_app_setting("watchtower_config", {})
            if settings.marketpilot_enable_live_fetch and cfg.get("auto_refresh_enabled", True):
                await refresh_all_news_sources()
            interval = int(cfg.get("news_refresh_seconds", settings.marketpilot_news_refresh_seconds))
            await asyncio.sleep(max(interval, 60))
        except asyncio.CancelledError:
            break
        except Exception as exc:
            log_event("scheduler", "ERROR", "Background scheduler cycle failed", {"error": str(exc)})
            await asyncio.sleep(120)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    _seed_defaults()
    global _scheduler_task
    settings = get_settings()
    if settings.marketpilot_env != "test":
        _scheduler_task = asyncio.create_task(_background_scheduler())
    yield
    if _scheduler_task:
        _scheduler_task.cancel()
        try:
            await _scheduler_task
        except asyncio.CancelledError:
            pass


settings = get_settings()
app = FastAPI(
    title="MARKETPILOT API",
    description="Autonomous AI Financial Market Intelligence & Investigation Platform (NSE/BSE)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_origin_regex=settings.marketpilot_cors_origin_regex or None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class RegisterRequest(BaseModel):
    email: str
    password: str = Field(min_length=6)
    full_name: str = ""


class LoginRequest(BaseModel):
    email: str
    password: str


class WatchtowerScanRequest(BaseModel):
    symbols: list[str] | None = None
    replay_mode: bool = False
    auto_investigate: bool = True
    price_zscore_threshold: float | None = Field(default=None, ge=0.5, le=10.0)
    volume_zscore_threshold: float | None = Field(default=None, ge=0.5, le=10.0)
    volatility_ratio_threshold: float | None = Field(default=None, ge=1.0, le=10.0)


class ManualInvestigationRequest(BaseModel):
    symbol: str
    replay_mode: bool = False
    question: str | None = None


class AssistantRequest(BaseModel):
    question: str = Field(min_length=2)
    replay_mode: bool = False
    symbol: str | None = None


class WatchlistCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = ""


class WatchlistItemRequest(BaseModel):
    symbol: str
    exchange: str = "NSE"
    price_zscore_threshold: float | None = None
    volume_zscore_threshold: float | None = None
    notes: str = ""


class HoldingRequest(BaseModel):
    symbol: str
    exchange: str = "NSE"
    quantity: float = Field(gt=0)
    avg_buy_price: float = Field(ge=0)
    notes: str = ""


class SettingsUpdateRequest(BaseModel):
    news_refresh_seconds: int | None = Field(default=None, ge=60, le=3600)
    price_zscore_threshold: float | None = Field(default=None, ge=0.5, le=6.0)
    volume_zscore_threshold: float | None = Field(default=None, ge=0.5, le=6.0)
    volatility_ratio_threshold: float | None = Field(default=None, ge=1.0, le=5.0)
    auto_refresh_enabled: bool | None = None
    auto_investigate: bool | None = None


# ---------------------------------------------------------------------------
# Health & System Provenance Status
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "MARKETPILOT", "timestamp": utc_now_iso()}


@app.get("/api/system/status")
def system_status() -> dict[str, Any]:
    s = get_settings()
    sources = get_news_sources()
    live_sources = sum(1 for x in sources if x["status"] == "LIVE")
    error_sources = sum(1 for x in sources if x["status"] == "ERROR")
    with db_session() as conn:
        live_news = conn.execute("SELECT COUNT(*) AS c FROM news_articles WHERE is_replay = 0").fetchone()["c"]
        replay_news = conn.execute("SELECT COUNT(*) AS c FROM news_articles WHERE is_replay = 1").fetchone()["c"]
        alerts_total = conn.execute("SELECT COUNT(*) AS c FROM market_alerts").fetchone()["c"]
        invs_total = conn.execute("SELECT COUNT(*) AS c FROM investigations").fetchone()["c"]
    return {
        "timestamp": utc_now_iso(),
        "ai_provider": {
            "gemini_configured": s.gemini_configured,
            "status": ai_provider.status_label,
        },
        "database": {
            "active_engine": "SQLite (local zero-config)",
            "supabase_configured": s.supabase_configured,
            "supabase_schema_ready": True,
        },
        "market_data": {
            "provider": "Yahoo Finance (yfinance) with Historical Fallback",
            "live_fetch_enabled": s.marketpilot_enable_live_fetch,
            "provider_status": market_data_service.provider_status,
            "active_mode": market_data_service.active_mode,
            "last_refresh_at": market_data_service.last_refresh_at,
        },
        "news_ingestion": {
            "total_sources": len(sources),
            "live_sources": live_sources,
            "error_sources": error_sources,
            "live_articles_stored": live_news,
            "replay_articles_stored": replay_news,
        },
        "counts": {"alerts": alerts_total, "investigations": invs_total},
        "watchtower_config": get_app_setting(
            "watchtower_config",
            {
                "news_refresh_seconds": s.marketpilot_news_refresh_seconds,
                "price_zscore_threshold": s.marketpilot_zscore_price_threshold,
                "volume_zscore_threshold": s.marketpilot_zscore_volume_threshold,
                "volatility_ratio_threshold": s.marketpilot_volatility_ratio_threshold,
                "auto_refresh_enabled": True,
                "auto_investigate": True,
            },
        ),
        "external_integrations": [
            {"name": "Yahoo Finance (NSE/BSE delayed OHLCV)", "status": "OPERATIONAL" if market_data_service.active_mode in {"LIVE", "DELAYED"} else "HISTORICAL / FALLBACK"},
            {"name": "Public RSS Feeds (ET, Mint, BS, RBI, SEBI, Cyber)", "status": "OPERATIONAL" if live_sources > 0 else "ATTEMPTING / FALLBACK"},
            {"name": "Google Gemini API", "status": "CONFIGURED" if s.gemini_configured else "API KEY REQUIRED"},
            {"name": "Supabase (PostgreSQL + Auth + RLS)", "status": "CONFIGURED" if s.supabase_configured else "API KEY REQUIRED"},
            {"name": "NSE Corporate Announcements Direct API", "status": "PAID / APPROVED ACCESS REQUIRED"},
            {"name": "TrueData / Alpha Vantage / Twelve Data", "status": "PAID / API KEY REQUIRED"},
        ],
    }


# ---------------------------------------------------------------------------
# Auth Endpoints
# ---------------------------------------------------------------------------
@app.post("/api/auth/register")
def register(body: RegisterRequest) -> dict[str, Any]:
    user = create_user(body.email, body.password, body.full_name)
    token = create_access_token(user["id"], user["email"], user["role"])
    return {"access_token": token, "token_type": "bearer", "user": user}


@app.post("/api/auth/login")
def login(body: LoginRequest) -> dict[str, Any]:
    email_norm = body.email.strip().lower()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email_norm,)).fetchone()
    if not row or not verify_password(body.password, row["password_hash"], row["password_salt"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(row["id"], row["email"], row["role"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": row["id"], "email": row["email"], "full_name": row["full_name"], "role": row["role"]},
    }


@app.get("/api/auth/me")
def me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"user": user}


# ---------------------------------------------------------------------------
# Market Intelligence Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/market/overview")
def market_overview(
    replay_mode: bool = Query(default=False),
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    return market_data_service.get_overview(replay_mode=replay_mode, force_refresh=refresh)


@app.get("/api/market/stocks")
def market_stocks() -> dict[str, Any]:
    return {"stocks": STOCK_REGISTRY, "sectors": SECTORS, "indices": list(INDEX_REGISTRY.values())}


@app.get("/api/market/series/{symbol}")
def market_series(
    symbol: str,
    replay_mode: bool = Query(default=False),
    refresh: bool = Query(default=False),
) -> dict[str, Any]:
    res = market_data_service.get_series(symbol, replay_mode=replay_mode, force_refresh=refresh)
    if res.get("data_mode") == "UNAVAILABLE":
        raise HTTPException(status_code=404, detail=res.get("error", "Symbol unavailable"))
    return res


# ---------------------------------------------------------------------------
# Autonomous Watchtower & Alerts
# ---------------------------------------------------------------------------
@app.get("/api/watchtower/alerts")
def get_alerts(
    replay_mode: bool | None = Query(default=None),
    limit: int = Query(default=40, ge=1, le=200),
) -> dict[str, Any]:
    clauses = []
    params: list[Any] = []
    if replay_mode is not None:
        clauses.append("is_replay = ?")
        params.append(1 if replay_mode else 0)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(limit)
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM market_alerts {where} ORDER BY detected_at DESC LIMIT ?",
            params,
        ).fetchall()
    alerts = []
    for r in rows:
        d = dict(r)
        d["metrics"] = json.loads(d.pop("metrics_json", "{}") or "{}")
        d["is_replay"] = bool(d["is_replay"])
        alerts.append(d)
    return {"alerts": alerts, "count": len(alerts)}


@app.post("/api/watchtower/scan")
def trigger_watchtower_scan(body: WatchtowerScanRequest) -> dict[str, Any]:
    return run_watchtower_scan(
        symbols=body.symbols,
        replay_mode=body.replay_mode,
        auto_investigate=body.auto_investigate,
        price_z_threshold=body.price_zscore_threshold,
        volume_z_threshold=body.volume_zscore_threshold,
        volatility_ratio_threshold=body.volatility_ratio_threshold,
    )


@app.patch("/api/watchtower/alerts/{alert_id}")
def update_alert_status(alert_id: str, status: str = Query(...)) -> dict[str, Any]:
    if status not in {"OPEN", "INVESTIGATING", "RESOLVED", "DISMISSED"}:
        raise HTTPException(status_code=400, detail="Invalid alert status")
    with db_session() as conn:
        cur = conn.execute("UPDATE market_alerts SET status = ? WHERE id = ?", (status, alert_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Alert not found")
    return {"id": alert_id, "status": status}


# ---------------------------------------------------------------------------
# Multi-Agent Investigations
# ---------------------------------------------------------------------------
@app.get("/api/investigations")
def get_investigations(replay_mode: bool | None = Query(default=None), limit: int = Query(default=30)) -> dict[str, Any]:
    items = list_investigations(is_replay=replay_mode, limit=limit)
    return {"investigations": items, "count": len(items)}


@app.get("/api/investigations/{inv_id}")
def get_investigation_detail(inv_id: str) -> dict[str, Any]:
    item = get_investigation(inv_id)
    if not item:
        raise HTTPException(status_code=404, detail="Investigation not found")
    return item


@app.post("/api/investigations/run")
def run_manual_investigation(
    body: ManualInvestigationRequest,
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    if body.symbol.upper() not in STOCK_MAP and body.symbol.upper() not in INDEX_REGISTRY:
        raise HTTPException(status_code=404, detail=f"Symbol '{body.symbol}' not in verified NSE/BSE registry.")
    return run_investigation_sync(
        symbol=body.symbol,
        trigger_type="HISTORICAL_REPLAY" if body.replay_mode else "MANUAL",
        replay_mode=body.replay_mode,
        user_id=user["id"] if user else None,
        user_question=body.question,
    )


# ---------------------------------------------------------------------------
# Live News Intelligence
# ---------------------------------------------------------------------------
@app.get("/api/news")
def get_news(
    replay_mode: bool = Query(default=False),
    category: str | None = Query(default=None),
    source_id: str | None = Query(default=None),
    sentiment: str | None = Query(default=None),
    symbol: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> dict[str, Any]:
    articles = query_news(
        is_replay=replay_mode,
        category=category,
        source_id=source_id,
        sentiment=sentiment,
        symbol=symbol,
        search=search,
        limit=limit,
    )
    sources = get_news_sources()
    return {
        "is_replay": replay_mode,
        "count": len(articles),
        "articles": articles,
        "sources": sources,
        "last_refresh_at": max((s["last_success_at"] for s in sources if s["last_success_at"]), default=None),
    }


@app.get("/api/news/sources")
def list_news_sources() -> dict[str, Any]:
    return {"sources": get_news_sources()}


@app.post("/api/news/refresh")
async def trigger_news_refresh(source_id: str | None = Query(default=None)) -> dict[str, Any]:
    return await refresh_all_news_sources([source_id] if source_id else None)


# ---------------------------------------------------------------------------
# RBI & Macro / Cybersecurity / Business Intelligence
# ---------------------------------------------------------------------------
@app.get("/api/macro")
def macro_overview(replay_mode: bool = Query(default=False)) -> dict[str, Any]:
    return get_macro_overview(replay_mode=replay_mode)


@app.get("/api/cyber")
def cyber_overview(replay_mode: bool = Query(default=False)) -> dict[str, Any]:
    return get_cyber_intelligence(replay_mode=replay_mode)


@app.get("/api/business/profiles")
def business_profiles(replay_mode: bool = Query(default=False)) -> dict[str, Any]:
    overview = market_data_service.get_overview(replay_mode=replay_mode)
    invs = list_investigations(is_replay=replay_mode, limit=50)
    profiles = []
    for st in overview["stocks"]:
        sym = st["symbol"]
        related_news = query_news(is_replay=replay_mode, symbol=sym, limit=5)
        related_invs = [i for i in invs if i["symbol"] == sym]
        profiles.append(
            st
            | {
                "recent_news_count": len(related_news),
                "latest_news": related_news[:3],
                "investigation_count": len(related_invs),
                "latest_investigation_id": related_invs[0]["id"] if related_invs else None,
            }
        )
    return {
        "data_mode": overview["data_mode"],
        "sectors": overview["sectors"],
        "profiles": profiles,
    }


# ---------------------------------------------------------------------------
# Conversational AI Market Assistant
# ---------------------------------------------------------------------------
@app.post("/api/assistant/ask")
async def assistant_ask(body: AssistantRequest) -> dict[str, Any]:
    return await answer_assistant_question(
        question=body.question,
        replay_mode=body.replay_mode,
        symbol=body.symbol,
    )


# ---------------------------------------------------------------------------
# Portfolio Risk Awareness (Hypothetical only — no order execution)
# ---------------------------------------------------------------------------
@app.get("/api/portfolio")
def get_portfolio(
    replay_mode: bool = Query(default=False),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    with db_session() as conn:
        if user:
            rows = conn.execute("SELECT * FROM portfolio_holdings WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC", (user["id"],)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM portfolio_holdings WHERE user_id IS NULL ORDER BY created_at DESC").fetchall()

    overview = market_data_service.get_overview(replay_mode=replay_mode)
    price_map = {s["symbol"]: s for s in overview["stocks"]}

    holdings = []
    total_invested = 0.0
    total_value = 0.0
    sector_values: dict[str, float] = {}

    for r in rows:
        sym = r["symbol"].upper()
        st = price_map.get(sym)
        curr_price = float(st["price"]) if st else float(r["avg_buy_price"])
        invested = float(r["quantity"]) * float(r["avg_buy_price"])
        value = float(r["quantity"]) * curr_price
        pnl = value - invested
        pnl_pct = (pnl / invested * 100.0) if invested > 0 else 0.0
        sector = st["sector"] if st else "Unknown"
        total_invested += invested
        total_value += value
        sector_values[sector] = sector_values.get(sector, 0.0) + value
        holdings.append(
            {
                "id": r["id"],
                "symbol": sym,
                "name": st["name"] if st else sym,
                "sector": sector,
                "exchange": r["exchange"],
                "quantity": float(r["quantity"]),
                "avg_buy_price": float(r["avg_buy_price"]),
                "current_price": curr_price,
                "invested_value": round(invested, 2),
                "current_value": round(value, 2),
                "pnl": round(pnl, 2),
                "pnl_pct": round(pnl_pct, 2),
                "day_change_pct": st["change_pct"] if st else 0.0,
                "notes": r["notes"],
                "data_mode": st["data_mode"] if st else "HISTORICAL",
            }
        )

    for h in holdings:
        h["weight_pct"] = round((h["current_value"] / total_value * 100.0), 2) if total_value > 0 else 0.0

    sector_exposure = [
        {
            "sector": sec,
            "value": round(val, 2),
            "weight_pct": round((val / total_value * 100.0), 2) if total_value > 0 else 0.0,
        }
        for sec, val in sorted(sector_values.items(), key=lambda x: x[1], reverse=True)
    ]

    max_stock_w = max((h["weight_pct"] for h in holdings), default=0.0)
    max_sector_w = max((s["weight_pct"] for s in sector_exposure), default=0.0)
    risk_warnings = []
    if max_stock_w > 35:
        risk_warnings.append(f"High single-company concentration ({max_stock_w:.1f}% > 35% threshold).")
    if max_sector_w > 45:
        risk_warnings.append(f"Elevated sector concentration ({max_sector_w:.1f}% > 45% threshold).")
    if len(holdings) < 4 and len(holdings) > 0:
        risk_warnings.append("Limited diversification (fewer than 4 holdings).")

    # Simple Herfindahl-Hirschman Index concentration metric (0-10000)
    hhi = round(sum((h["weight_pct"]) ** 2 for h in holdings), 0)

    return {
        "holdings": holdings,
        "summary": {
            "total_invested": round(total_invested, 2),
            "total_value": round(total_value, 2),
            "total_pnl": round(total_value - total_invested, 2),
            "total_pnl_pct": round(((total_value - total_invested) / total_invested * 100.0), 2) if total_invested > 0 else 0.0,
            "hhi_concentration": hhi,
            "max_stock_weight_pct": max_stock_w,
            "max_sector_weight_pct": max_sector_w,
            "risk_level": "HIGH" if hhi > 3500 else ("MODERATE" if hhi > 2200 else "DIVERSIFIED"),
            "risk_warnings": risk_warnings,
            "data_mode": overview["data_mode"],
        },
        "sector_exposure": sector_exposure,
        "disclaimer": "Hypothetical portfolio awareness only. MarketPilot does not execute trades, predict returns, or offer investment advice.",
    }


@app.post("/api/portfolio/holdings")
def add_holding(body: HoldingRequest, user: dict[str, Any] | None = Depends(get_optional_user)) -> dict[str, Any]:
    sym = body.symbol.upper()
    if sym not in STOCK_MAP:
        raise HTTPException(status_code=400, detail=f"Symbol '{sym}' is not in verified NSE/BSE registry.")
    hid = str(uuid.uuid4())
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            "INSERT INTO portfolio_holdings (id, user_id, symbol, exchange, quantity, avg_buy_price, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (hid, user["id"] if user else None, sym, body.exchange, body.quantity, body.avg_buy_price, body.notes, now, now),
        )
    return {"id": hid, "symbol": sym}


@app.delete("/api/portfolio/holdings/{holding_id}")
def delete_holding(holding_id: str) -> dict[str, Any]:
    with db_session() as conn:
        conn.execute("DELETE FROM portfolio_holdings WHERE id = ?", (holding_id,))
    return {"deleted": holding_id}


# ---------------------------------------------------------------------------
# Watchlists
# ---------------------------------------------------------------------------
@app.get("/api/watchlists")
def list_watchlists(user: dict[str, Any] | None = Depends(get_optional_user)) -> dict[str, Any]:
    with db_session() as conn:
        if user:
            wls = conn.execute("SELECT * FROM watchlists WHERE user_id = ? OR user_id IS NULL ORDER BY is_default DESC, created_at ASC", (user["id"],)).fetchall()
        else:
            wls = conn.execute("SELECT * FROM watchlists WHERE user_id IS NULL ORDER BY is_default DESC, created_at ASC").fetchall()
        out = []
        for w in wls:
            items = conn.execute("SELECT * FROM watchlist_items WHERE watchlist_id = ? ORDER BY symbol ASC", (w["id"],)).fetchall()
            out.append(dict(w) | {"is_default": bool(w["is_default"]), "items": [dict(i) for i in items]})
    return {"watchlists": out}


@app.post("/api/watchlists")
def create_watchlist(body: WatchlistCreateRequest, user: dict[str, Any] | None = Depends(get_optional_user)) -> dict[str, Any]:
    wid = str(uuid.uuid4())
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            "INSERT INTO watchlists (id, user_id, name, description, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)",
            (wid, user["id"] if user else None, body.name, body.description, now, now),
        )
    return {"id": wid, "name": body.name}


@app.post("/api/watchlists/{watchlist_id}/items")
def add_watchlist_item(watchlist_id: str, body: WatchlistItemRequest) -> dict[str, Any]:
    sym = body.symbol.upper()
    if sym not in STOCK_MAP:
        raise HTTPException(status_code=400, detail=f"Symbol '{sym}' is not in verified NSE/BSE registry.")
    iid = str(uuid.uuid4())
    with db_session() as conn:
        try:
            conn.execute(
                "INSERT INTO watchlist_items (id, watchlist_id, symbol, exchange, price_zscore_threshold, volume_zscore_threshold, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (iid, watchlist_id, sym, body.exchange, body.price_zscore_threshold, body.volume_zscore_threshold, body.notes, utc_now_iso()),
            )
        except Exception:
            raise HTTPException(status_code=409, detail=f"{sym} is already in this watchlist.")
    return {"id": iid, "symbol": sym}


@app.delete("/api/watchlists/{watchlist_id}/items/{symbol}")
def remove_watchlist_item(watchlist_id: str, symbol: str) -> dict[str, Any]:
    with db_session() as conn:
        conn.execute("DELETE FROM watchlist_items WHERE watchlist_id = ? AND symbol = ?", (watchlist_id, symbol.upper()))
    return {"removed": symbol.upper()}


# ---------------------------------------------------------------------------
# Settings & Logs
# ---------------------------------------------------------------------------
@app.get("/api/settings")
def get_settings_api() -> dict[str, Any]:
    s = get_settings()
    cfg = get_app_setting(
        "watchtower_config",
        {
            "news_refresh_seconds": s.marketpilot_news_refresh_seconds,
            "price_zscore_threshold": s.marketpilot_zscore_price_threshold,
            "volume_zscore_threshold": s.marketpilot_zscore_volume_threshold,
            "volatility_ratio_threshold": s.marketpilot_volatility_ratio_threshold,
            "auto_refresh_enabled": True,
            "auto_investigate": True,
        },
    )
    return {"watchtower_config": cfg}


@app.patch("/api/settings")
def update_settings_api(body: SettingsUpdateRequest) -> dict[str, Any]:
    s = get_settings()
    current = get_app_setting(
        "watchtower_config",
        {
            "news_refresh_seconds": s.marketpilot_news_refresh_seconds,
            "price_zscore_threshold": s.marketpilot_zscore_price_threshold,
            "volume_zscore_threshold": s.marketpilot_zscore_volume_threshold,
            "volatility_ratio_threshold": s.marketpilot_volatility_ratio_threshold,
            "auto_refresh_enabled": True,
            "auto_investigate": True,
        },
    )
    updates = body.model_dump(exclude_none=True)
    current.update(updates)
    set_app_setting("watchtower_config", current)
    return {"watchtower_config": current}


@app.get("/api/logs")
def get_logs(limit: int = Query(default=40, ge=1, le=200)) -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM ingestion_logs ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return {"logs": [dict(r) for r in rows]}
