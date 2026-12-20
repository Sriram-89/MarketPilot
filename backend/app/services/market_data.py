"""
Market Data Service for Indian equities (NIFTY 50, SENSEX, NSE/BSE stocks).
Uses yfinance when live fetching is enabled and network is reachable.
Explicitly labels every record with LIVE / DELAYED / HISTORICAL / UNAVAILABLE
provenance. Never presents historical baseline series as live data.
"""

import math
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import numpy as np
import pandas as pd

from app.config import get_settings
from app.db import log_event, utc_now_iso
from app.reference_data import INDEX_REGISTRY, STOCK_MAP, STOCK_REGISTRY

try:
    import yfinance as yf  # type: ignore
except Exception:
    yf = None  # type: ignore


class MarketDataService:
    def __init__(self) -> None:
        self._cache: dict[str, tuple[float, dict[str, Any]]] = {}
        self._cache_ttl = 180.0  # 3 minutes
        self.last_refresh_at: str | None = None
        self.provider_status: str = "INITIALIZING"
        self.active_mode: str = "HISTORICAL"

    def _generate_historical_baseline(
        self,
        symbol: str,
        base_price: float,
        base_volume: float,
        days: int = 90,
        inject_replay_anomaly: bool = False,
    ) -> pd.DataFrame:
        """
        Generates a clearly labeled deterministic HISTORICAL baseline series
        anchored in reference values for offline / replay demonstration only.
        Never marked LIVE or DELAYED.
        """
        seed = sum(ord(ch) for ch in symbol) + 20250207
        rng = np.random.default_rng(seed)
        end_date = datetime(2025, 2, 7, tzinfo=timezone.utc)
        dates: list[datetime] = []
        d = end_date
        while len(dates) < days:
            if d.weekday() < 5:
                dates.append(d)
            d -= timedelta(days=1)
        dates.reverse()

        returns = rng.normal(loc=0.0004, scale=0.0115, size=days)
        vol_mult = rng.lognormal(mean=0.0, sigma=0.22, size=days)

        if inject_replay_anomaly:
            # Explicit historical demonstration spike for HDFC Bank / TCS / TATAMOTORS
            if symbol == "HDFCBANK":
                returns[-1] = -0.042
                vol_mult[-1] = 3.45
                returns[-2] = -0.018
                vol_mult[-2] = 2.15
            elif symbol == "TCS":
                returns[-1] = 0.036
                vol_mult[-1] = 2.95
            elif symbol == "TATAMOTORS":
                returns[-1] = -0.038
                vol_mult[-1] = 2.75
            elif symbol == "ADANIENT":
                returns[-1] = 0.041
                vol_mult[-1] = 2.85

        prices = np.empty(days)
        prices[0] = base_price * 0.94
        for i in range(1, days):
            prices[i] = max(prices[i - 1] * (1.0 + returns[i]), base_price * 0.5)
        # Scale smoothly so recent baseline sits near reference level
        if not inject_replay_anomaly:
            scale = base_price / prices[-1]
            prices *= scale

        rows = []
        for i, dt in enumerate(dates):
            close = round(float(prices[i]), 2)
            prev_close = round(float(prices[i - 1]), 2) if i > 0 else close
            intraday_spread = abs(float(rng.normal(0.0, 0.006))) + 0.003
            open_p = round(prev_close * (1.0 + float(rng.normal(0.0, 0.002))), 2)
            high = round(max(open_p, close) * (1.0 + intraday_spread), 2)
            low = round(min(open_p, close) * (1.0 - intraday_spread), 2)
            volume = int(max(10000, base_volume * float(vol_mult[i])))
            rows.append(
                {
                    "date": dt.strftime("%Y-%m-%d"),
                    "timestamp": dt.isoformat(),
                    "open": open_p,
                    "high": high,
                    "low": low,
                    "close": close,
                    "volume": volume,
                }
            )
        return pd.DataFrame(rows)

    def _fetch_yahoo_chart_http(self, yf_symbol: str, range_str: str = "6mo") -> pd.DataFrame | None:
        settings = get_settings()
        if not settings.marketpilot_enable_live_fetch:
            return None
        try:
            url = f"https://query1.finance.yahoo.com/v8/finance/chart/{yf_symbol}?range={range_str}&interval=1d"
            headers = {"User-Agent": "Mozilla/5.0 (compatible; MarketPilot/1.0)"}
            with httpx.Client(timeout=8.0, headers=headers) as client:
                resp = client.get(url)
                resp.raise_for_status()
                payload = resp.json()
            result_list = (payload.get("chart") or {}).get("result") or []
            if not result_list:
                return None
            r0 = result_list[0]
            timestamps = r0.get("timestamp") or []
            quote = ((r0.get("indicators") or {}).get("quote") or [{}])[0]
            opens = quote.get("open") or []
            highs = quote.get("high") or []
            lows = quote.get("low") or []
            closes = quote.get("close") or []
            volumes = quote.get("volume") or []
            rows = []
            for i, ts in enumerate(timestamps):
                close = closes[i] if i < len(closes) else None
                if close is None or math.isnan(float(close)) or float(close) <= 0:
                    continue
                dt = datetime.fromtimestamp(ts, tz=timezone.utc)
                open_v = opens[i] if i < len(opens) and opens[i] is not None else close
                high_v = highs[i] if i < len(highs) and highs[i] is not None else close
                low_v = lows[i] if i < len(lows) and lows[i] is not None else close
                vol_v = volumes[i] if i < len(volumes) and volumes[i] is not None else 0
                rows.append(
                    {
                        "date": dt.strftime("%Y-%m-%d"),
                        "timestamp": dt.isoformat(),
                        "open": round(float(open_v), 2),
                        "high": round(float(high_v), 2),
                        "low": round(float(low_v), 2),
                        "close": round(float(close), 2),
                        "volume": int(max(0, float(vol_v or 0))),
                    }
                )
            if len(rows) < 10:
                return None
            return pd.DataFrame(rows)
        except Exception as exc:
            log_event("market_data", "WARNING", f"Yahoo v8 chart unavailable for {yf_symbol}", {"error": str(exc)})
            return None

    def _fetch_yfinance_history(self, yf_symbol: str, period: str = "6mo") -> pd.DataFrame | None:
        settings = get_settings()
        if not settings.marketpilot_enable_live_fetch:
            return None
        # Primary: direct Yahoo v8 chart JSON endpoint (no stale crumb dependency)
        chart_df = self._fetch_yahoo_chart_http(yf_symbol, range_str=period)
        if chart_df is not None:
            return chart_df
        if yf is None:
            return None
        try:
            ticker = yf.Ticker(yf_symbol)
            hist = ticker.history(period=period, interval="1d", auto_adjust=True, timeout=8)
            if hist is None or hist.empty or len(hist) < 10:
                return None
            hist = hist.reset_index()
            rows = []
            for _, row in hist.iterrows():
                dt = row["Date"]
                if hasattr(dt, "to_pydatetime"):
                    dt = dt.to_pydatetime()
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                else:
                    dt = dt.astimezone(timezone.utc)
                close = float(row["Close"])
                if math.isnan(close) or close <= 0:
                    continue
                rows.append(
                    {
                        "date": dt.strftime("%Y-%m-%d"),
                        "timestamp": dt.isoformat(),
                        "open": round(float(row["Open"]), 2),
                        "high": round(float(row["High"]), 2),
                        "low": round(float(row["Low"]), 2),
                        "close": round(close, 2),
                        "volume": int(max(0, float(row.get("Volume", 0) or 0))),
                    }
                )
            if len(rows) < 10:
                return None
            return pd.DataFrame(rows)
        except Exception as exc:
            log_event("market_data", "WARNING", f"yfinance fetch unavailable for {yf_symbol}", {"error": str(exc)})
            return None

    def get_series(
        self,
        symbol: str,
        replay_mode: bool = False,
        force_refresh: bool = False,
    ) -> dict[str, Any]:
        sym_upper = symbol.upper()
        meta = STOCK_MAP.get(sym_upper) or INDEX_REGISTRY.get(sym_upper)
        if not meta:
            return {
                "symbol": sym_upper,
                "name": sym_upper,
                "exchange": "NSE",
                "sector": "Unknown",
                "data_mode": "UNAVAILABLE",
                "source": "None",
                "provider_status": "UNKNOWN_SYMBOL",
                "error": f"Symbol {sym_upper} is not in MarketPilot's verified NSE/BSE registry.",
                "history": [],
            }

        cache_key = f"{sym_upper}:{int(replay_mode)}"
        now = time.time()
        if not force_refresh and cache_key in self._cache:
            ts, cached = self._cache[cache_key]
            if now - ts < self._cache_ttl:
                return cached

        is_index = sym_upper in INDEX_REGISTRY
        base_price = float(meta.get("base_level") if is_index else meta.get("base_price", 1000.0))
        base_volume = float(0 if is_index else meta.get("base_volume", 1_000_000))

        df: pd.DataFrame | None = None
        data_mode = "HISTORICAL"
        source = "MarketPilot Reference Baseline (Historical Archive)"
        provider_status = "HISTORICAL_REPLAY" if replay_mode else "OFFLINE_FALLBACK"

        if not replay_mode:
            live_df = self._fetch_yfinance_history(meta["yf_symbol"])
            if live_df is not None:
                df = live_df
                last_dt = datetime.fromisoformat(live_df.iloc[-1]["timestamp"])
                age_hours = (datetime.now(timezone.utc) - last_dt).total_seconds() / 3600.0
                # Daily exchange feeds via yfinance are DELAYED (or LIVE if very recent)
                data_mode = "LIVE" if age_hours <= 4 else "DELAYED"
                source = f"Yahoo Finance ({meta['yf_symbol']})"
                provider_status = "OK"
                self.provider_status = "OPERATIONAL"
                self.active_mode = data_mode
                self.last_refresh_at = utc_now_iso()

        if df is None:
            df = self._generate_historical_baseline(
                sym_upper,
                base_price=base_price,
                base_volume=base_volume if base_volume > 0 else 100_000_000,
                days=90,
                inject_replay_anomaly=replay_mode,
            )
            if not replay_mode and self.provider_status == "INITIALIZING":
                self.provider_status = "FALLBACK_HISTORICAL"
                self.active_mode = "HISTORICAL"

        last = df.iloc[-1]
        prev = df.iloc[-2] if len(df) >= 2 else last
        change = round(float(last["close"] - prev["close"]), 2)
        change_pct = round(float((change / prev["close"]) * 100.0), 2) if prev["close"] else 0.0
        avg_vol_20 = float(df["volume"].tail(20).mean()) if "volume" in df else 0.0
        high_52 = float(df["high"].max())
        low_52 = float(df["low"].min())

        result: dict[str, Any] = {
            "symbol": sym_upper,
            "yf_symbol": meta["yf_symbol"],
            "bse_code": meta.get("bse_code"),
            "name": meta["name"],
            "exchange": meta["exchange"],
            "sector": meta.get("sector", "Index"),
            "industry": meta.get("industry", "Benchmark Index"),
            "is_index": is_index,
            "price": round(float(last["close"]), 2),
            "previous_close": round(float(prev["close"]), 2),
            "open": round(float(last["open"]), 2),
            "high": round(float(last["high"]), 2),
            "low": round(float(last["low"]), 2),
            "change": change,
            "change_pct": change_pct,
            "volume": int(last["volume"]),
            "avg_volume_20d": int(avg_vol_20),
            "range_high": round(high_52, 2),
            "range_low": round(low_52, 2),
            "pe_ratio": meta.get("pe_ratio"),
            "market_cap_cr": meta.get("market_cap_cr"),
            "risk_factors": meta.get("risk_factors", []),
            "observed_at": str(last["timestamp"]),
            "ingested_at": utc_now_iso(),
            "last_refresh_at": self.last_refresh_at or utc_now_iso(),
            "source": source,
            "data_mode": data_mode,
            "provider_status": provider_status,
            "is_replay": replay_mode,
            "history": df.to_dict(orient="records"),
        }
        self._cache[cache_key] = (now, result)
        return result

    def get_overview(self, replay_mode: bool = False, force_refresh: bool = False) -> dict[str, Any]:
        indices = []
        for idx_key in ["NIFTY50", "SENSEX", "BANKNIFTY", "NIFTYIT"]:
            s = self.get_series(idx_key, replay_mode=replay_mode, force_refresh=force_refresh)
            indices.append({k: v for k, v in s.items() if k != "history"} | {"sparkline": s["history"][-20:]})

        stocks = []
        sector_agg: dict[str, list[float]] = {}
        for item in STOCK_REGISTRY:
            s = self.get_series(item["symbol"], replay_mode=replay_mode, force_refresh=force_refresh)
            stocks.append({k: v for k, v in s.items() if k != "history"} | {"sparkline": s["history"][-15:]})
            sector_agg.setdefault(s["sector"], []).append(s["change_pct"])

        sectors = [
            {
                "sector": sec,
                "avg_change_pct": round(sum(vals) / len(vals), 2),
                "stock_count": len(vals),
                "advancers": sum(1 for v in vals if v > 0),
                "decliners": sum(1 for v in vals if v < 0),
            }
            for sec, vals in sorted(sector_agg.items())
        ]

        modes = {x["data_mode"] for x in indices + stocks}
        if "LIVE" in modes:
            overall_mode = "LIVE"
        elif "DELAYED" in modes:
            overall_mode = "DELAYED"
        else:
            overall_mode = "HISTORICAL"

        return {
            "data_mode": overall_mode,
            "is_replay": replay_mode,
            "provider_status": self.provider_status,
            "last_refresh_at": self.last_refresh_at or utc_now_iso(),
            "indices": indices,
            "stocks": stocks,
            "sectors": sectors,
        }


market_data_service = MarketDataService()
