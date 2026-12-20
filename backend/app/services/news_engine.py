"""
Live News Intelligence & Ingestion Engine.
- Fetches legitimate public RSS/Atom feeds (financial, RBI, SEBI, cybersecurity).
- Uses retries with backoff, timeout protection, and graceful error handling.
- Deduplicates using canonical URL normalization + SHA-256 content fingerprinting.
- Classifies articles, maps NSE/BSE entities reliably, computes sentiment, and
  explicitly separates CONFIRMED FACT / AI INTERPRETATION / HYPOTHESIS.
- Keeps Historical Replay completely separated (is_replay=1, data_mode='HISTORICAL').
"""

import asyncio
import hashlib
import html
import re
import uuid
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import feedparser
import httpx

from app.config import get_settings
from app.db import db_session, log_event, utc_now_iso
from app.reference_data import DEFAULT_NEWS_SOURCES, HISTORICAL_REPLAY_NEWS, STOCK_REGISTRY

TRACKING_PARAMS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "ref"}

CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "Cybersecurity": [
        "cyber", "ransomware", "breach", "hack", "phishing", "malware", "vulnerability",
        "zero-day", "cve-", "cert-in", "ddos", "data leak", "credential", "scam", "exploit",
        "security flaw", "trojan", "infostealer",
    ],
    "Regulation": [
        "sebi", "circular", "penalty", "regulation", "regulatory", "compliance", "order",
        "fema", "gst", "license", "ban", "fine", "enforcement", "guidelines", "rbi directive",
    ],
    "Macro": [
        "rbi", "repo rate", "mpc", "inflation", "cpi", "wpi", "gdp", "iip", "fiscal",
        "interest rate", "monetary policy", "rupee", "usd/inr", "forex", "crude oil", "fed ",
        "treasury", "bond yield", "current account",
    ],
    "Earnings": [
        "q1", "q2", "q3", "q4", "quarterly", "net profit", "revenue", "ebitda", "margin",
        "earnings", "eps", "pat ", "results", "guidance",
    ],
    "Corporate Action": [
        "dividend", "buyback", "split", "bonus", "merger", "acquisition", "demerger",
        "board approves", "deal", "order win", "contract", "capex", "qip", "fundraise", "ipo",
    ],
    "Sector": [
        "banking", "it sector", "pharma", "auto sector", "ev ", "telecom", "fmcg",
        "infrastructure", "energy", "steel", "psu", "metal",
    ],
}

POSITIVE_WORDS = [
    "surge", "gain", "rally", "jump", "profit rises", "beats", "strong", "growth",
    "record", "upgrade", "approval", "win", "expansion", "positive", "recovery",
    "boost", "outperform", "dividend", "moderating", "easing", "multi-year",
]
NEGATIVE_WORDS = [
    "fall", "drop", "slump", "plunge", "loss", "miss", "decline", "downgrade",
    "breach", "hack", "ransomware", "phishing", "scam", "fraud", "penalty", "fine",
    "probe", "investigation", "warning", "alert", "vulnerability", "risk", "weak",
    "cut", "delay", "default", "lawsuit", "crash", "selloff",
]


def canonicalize_url(url: str) -> str:
    if not url:
        return ""
    parts = urlsplit(url.strip())
    scheme = parts.scheme.lower() or "https"
    netloc = parts.netloc.lower()
    if netloc.startswith("www."):
        netloc = netloc[4:]
    cleaned_q = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=False) if k.lower() not in TRACKING_PARAMS]
    path = parts.path.rstrip("/") or "/"
    return urlunsplit((scheme, netloc, path, urlencode(sorted(cleaned_q)), ""))


def content_fingerprint(title: str, source_id: str) -> str:
    norm = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", title.lower())).strip()
    return hashlib.sha256(f"{source_id}:{norm}".encode("utf-8")).hexdigest()


def strip_html(text: str) -> str:
    if not text:
        return ""
    clean = re.sub(r"<[^>]+>", " ", html.unescape(text))
    return re.sub(r"\s+", " ", clean).strip()


def parse_timestamp(raw_entry: Any) -> str:
    for field in ("published", "updated", "created"):
        val = getattr(raw_entry, field, None) or (raw_entry.get(field) if isinstance(raw_entry, dict) else None)
        if val:
            try:
                dt = parsedate_to_datetime(str(val))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                return dt.astimezone(timezone.utc).isoformat()
            except Exception:
                pass
    for field in ("published_parsed", "updated_parsed"):
        st = getattr(raw_entry, field, None) or (raw_entry.get(field) if isinstance(raw_entry, dict) else None)
        if st:
            try:
                return datetime(*st[:6], tzinfo=timezone.utc).isoformat()
            except Exception:
                pass
    return utc_now_iso()


def classify_article(title: str, description: str, source_type: str) -> str:
    text = f"{title} {description}".lower()
    if source_type == "cybersecurity":
        return "Cybersecurity"
    scores: dict[str, int] = {}
    for cat, kws in CATEGORY_KEYWORDS.items():
        score = sum(1 for kw in kws if kw in text)
        if score > 0:
            scores[cat] = score
    if source_type == "official_rbi" and scores.get("Macro", 0) == 0:
        scores["Macro"] = 1
    if source_type == "official_sebi" and scores.get("Regulation", 0) == 0:
        scores["Regulation"] = 1
    if not scores:
        return "Market"
    return max(scores.items(), key=lambda item: item[1])[0]


def extract_entities(title: str, description: str) -> tuple[list[str], list[str], list[str]]:
    text = f" {title} {description} ".lower()
    companies: list[str] = []
    symbols: list[str] = []
    sectors: set[str] = set()

    for stock in STOCK_REGISTRY:
        matched = False
        for alias in stock["aliases"]:
            pattern = rf"\b{re.escape(alias.lower())}\b"
            if re.search(pattern, text):
                matched = True
                break
        if matched:
            companies.append(stock["name"])
            symbols.append(stock["symbol"])
            sectors.add(stock["sector"])

    # Sector-level keywords when no specific company matched
    sector_kw = {
        "Banking & Finance": ["bank", "banking", "nbfc", "lender", "credit", "deposit", "rbi"],
        "Information Technology": ["it services", "software", "cloud", "outsourcing", "tech"],
        "Energy & Telecom": ["telecom", "5g", "refining", "oil", "gas", "power", "solar"],
        "Automobile": ["auto", "ev ", "vehicle", "car ", "suv", "truck"],
        "Pharma & Healthcare": ["pharma", "drug", "hospital", "fda", "biotech"],
        "FMCG & Consumer": ["fmcg", "consumer", "retail", "rural demand"],
        "Infrastructure": ["infrastructure", "capex", "highway", "cement", "engineering"],
    }
    for sec, kws in sector_kw.items():
        if any(kw in text for kw in kws):
            sectors.add(sec)

    return companies, symbols, sorted(sectors)


def analyze_sentiment(title: str, description: str) -> tuple[str, float]:
    text = f"{title} {description}".lower()
    pos = sum(1 for w in POSITIVE_WORDS if w in text)
    neg = sum(1 for w in NEGATIVE_WORDS if w in text)
    if pos == 0 and neg == 0:
        return "NEUTRAL", 0.0
    raw = (pos - neg) / max(pos + neg, 1)
    score = round(max(-1.0, min(1.0, raw)), 2)
    if score >= 0.18:
        return "POSITIVE", score
    if score <= -0.18:
        return "NEGATIVE", score
    return "NEUTRAL", score


def build_structured_analysis(
    title: str,
    summary: str,
    category: str,
    sentiment: str,
    source_name: str,
    symbols: list[str],
    sectors: list[str],
) -> dict[str, Any]:
    target = ", ".join(symbols[:4]) if symbols else (", ".join(sectors[:3]) if sectors else "broader Indian equities")
    confirmed_fact = f"Source '{source_name}' reported: \"{title}\"."
    ai_interpretation = (
        f"Categorized as {category} with {sentiment} lexical tone. "
        f"Potentially relevant to {target} based on verified entity and sector keyword mapping."
    )
    hypothesis = (
        f"If market participants treat this {category.lower()} development as material, "
        f"it could contribute to short-term sentiment or volume shifts in {target}. "
        f"Correlation with price moves does not establish causation."
    )
    implications = (
        f"Monitor official exchange filings, follow-up disclosures, and volume anomalies for {target}."
        if category in {"Cybersecurity", "Regulation", "Corporate Action", "Earnings"}
        else f"Track macro/sector sensitivity and watchlisted symbols linked to {target}."
    )
    relevance = 0.85 if symbols else (0.70 if category in {"Macro", "Regulation", "Cybersecurity"} else 0.55)
    confidence = 0.78 if symbols else 0.62
    return {
        "confirmed_fact": confirmed_fact,
        "ai_interpretation": ai_interpretation,
        "hypothesis": hypothesis,
        "implications": implications,
        "relevance_score": relevance,
        "confidence": confidence,
    }


def seed_news_sources_and_replay() -> None:
    now = utc_now_iso()
    with db_session() as conn:
        for src in DEFAULT_NEWS_SOURCES:
            conn.execute(
                """
                INSERT OR IGNORE INTO news_sources
                (id, name, source_type, url, enabled, refresh_interval_seconds, access_note, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    src["id"],
                    src["name"],
                    src["source_type"],
                    src["url"],
                    int(src.get("enabled", 1)),
                    int(src.get("refresh_interval_seconds", 300)),
                    src["access_note"],
                    "UNAVAILABLE" if src.get("enabled", 1) == 0 else "UNKNOWN",
                ),
            )

        # Seed clearly labeled HISTORICAL replay articles separately (is_replay = 1)
        for item in HISTORICAL_REPLAY_NEWS:
            c_url = canonicalize_url(item["canonical_url"])
            c_hash = content_fingerprint(item["title"], item["source_id"])
            conn.execute(
                """
                INSERT OR IGNORE INTO news_articles (
                    id, source_id, source_name, title, summary, raw_description,
                    canonical_url, content_hash, category, sentiment, sentiment_score,
                    relevance_score, confidence, companies_json, symbols_json, sectors_json,
                    confirmed_fact, ai_interpretation, hypothesis, implications,
                    analysis_mode, published_at, ingested_at, last_refresh_at, data_mode, is_replay
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    item["source_id"],
                    item["source_name"],
                    item["title"],
                    item["summary"],
                    item["summary"],
                    c_url,
                    c_hash,
                    item["category"],
                    item["sentiment"],
                    item["sentiment_score"],
                    0.90,
                    0.82,
                    __import__("json").dumps(item["companies"]),
                    __import__("json").dumps(item["symbols"]),
                    __import__("json").dumps(item["sectors"]),
                    item["confirmed_fact"],
                    item["ai_interpretation"],
                    item["hypothesis"],
                    "Historical replay evidence for hackathon workflow validation.",
                    "HISTORICAL_REPLAY",
                    item["published_at"],
                    now,
                    now,
                    "HISTORICAL",
                    1,
                ),
            )


async def _fetch_feed_xml(client: httpx.AsyncClient, url: str, retries: int) -> bytes:
    last_exc: Exception | None = None
    headers = {
        "User-Agent": "MarketPilot-Intelligence/1.0 (RSS Reader; +https://github.com/marketpilot)",
        "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5",
    }
    for attempt in range(retries + 1):
        try:
            resp = await client.get(url, headers=headers, follow_redirects=True)
            resp.raise_for_status()
            return resp.content
        except Exception as exc:
            last_exc = exc
            if attempt < retries:
                await asyncio.sleep(0.8 * (2**attempt))
    raise RuntimeError(str(last_exc) if last_exc else "Unknown feed fetch error")


def _compute_data_mode_from_published(published_iso: str) -> str:
    try:
        dt = datetime.fromisoformat(published_iso)
        age_hours = (datetime.now(timezone.utc) - dt).total_seconds() / 3600.0
        if age_hours <= 12:
            return "LIVE"
        if age_hours <= 96:
            return "DELAYED"
        return "HISTORICAL"
    except Exception:
        return "DELAYED"


async def refresh_all_news_sources(source_ids: list[str] | None = None) -> dict[str, Any]:
    settings = get_settings()
    if not settings.marketpilot_enable_live_fetch:
        return {"status": "SKIPPED", "reason": "Live fetch disabled in configuration", "inserted": 0, "sources": []}

    with db_session() as conn:
        if source_ids:
            placeholders = ",".join("?" for _ in source_ids)
            rows = conn.execute(
                f"SELECT * FROM news_sources WHERE enabled = 1 AND id IN ({placeholders})",
                source_ids,
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM news_sources WHERE enabled = 1").fetchall()
    sources = [dict(r) for r in rows]

    total_inserted = 0
    total_duplicates = 0
    results: list[dict[str, Any]] = []
    now = utc_now_iso()

    async with httpx.AsyncClient(timeout=settings.marketpilot_request_timeout_seconds) as client:
        for src in sources:
            src_id = src["id"]
            src_name = src["name"]
            attempt_at = utc_now_iso()
            inserted_for_src = 0
            dup_for_src = 0
            try:
                raw_xml = await _fetch_feed_xml(client, src["url"], retries=settings.marketpilot_max_feed_retries)
                parsed = feedparser.parse(raw_xml)
                entries = parsed.entries[:25]
                if not entries:
                    raise RuntimeError("Feed returned 0 entries (empty or unsupported format).")

                with db_session() as conn:
                    for entry in entries:
                        title = strip_html(getattr(entry, "title", "") or "")
                        link = getattr(entry, "link", "") or ""
                        if not title or not link:
                            continue
                        desc = strip_html(getattr(entry, "summary", "") or getattr(entry, "description", "") or "")
                        short_summary = desc[:340] + ("..." if len(desc) > 340 else "")
                        c_url = canonicalize_url(link)
                        c_hash = content_fingerprint(title, src_id)
                        published_at = parse_timestamp(entry)
                        category = classify_article(title, desc, src["source_type"])
                        companies, symbols, sectors = extract_entities(title, desc)
                        sentiment, sent_score = analyze_sentiment(title, desc)
                        analysis = build_structured_analysis(
                            title, short_summary, category, sentiment, src_name, symbols, sectors
                        )
                        mode = _compute_data_mode_from_published(published_at)

                        cur = conn.execute(
                            """
                            INSERT OR IGNORE INTO news_articles (
                                id, source_id, source_name, title, summary, raw_description,
                                canonical_url, content_hash, category, sentiment, sentiment_score,
                                relevance_score, confidence, companies_json, symbols_json, sectors_json,
                                confirmed_fact, ai_interpretation, hypothesis, implications,
                                analysis_mode, published_at, ingested_at, last_refresh_at, data_mode, is_replay
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
                            """,
                            (
                                str(uuid.uuid4()),
                                src_id,
                                src_name,
                                title,
                                short_summary or title,
                                desc[:1000],
                                c_url,
                                c_hash,
                                category,
                                sentiment,
                                sent_score,
                                analysis["relevance_score"],
                                analysis["confidence"],
                                __import__("json").dumps(companies),
                                __import__("json").dumps(symbols),
                                __import__("json").dumps(sectors),
                                analysis["confirmed_fact"],
                                analysis["ai_interpretation"],
                                analysis["hypothesis"],
                                analysis["implications"],
                                "DETERMINISTIC",
                                published_at,
                                attempt_at,
                                attempt_at,
                                mode,
                            ),
                        )
                        if cur.rowcount > 0:
                            inserted_for_src += 1
                        else:
                            dup_for_src += 1

                    conn.execute(
                        """
                        UPDATE news_sources
                        SET status = 'LIVE', last_attempt_at = ?, last_success_at = ?,
                            last_error = NULL, items_fetched = ?
                        WHERE id = ?
                        """,
                        (attempt_at, attempt_at, len(entries), src_id),
                    )
                total_inserted += inserted_for_src
                total_duplicates += dup_for_src
                results.append(
                    {
                        "id": src_id,
                        "name": src_name,
                        "status": "LIVE",
                        "fetched": len(entries),
                        "inserted": inserted_for_src,
                        "duplicates_skipped": dup_for_src,
                    }
                )
            except Exception as exc:
                err_msg = str(exc)[:300]
                with db_session() as conn:
                    conn.execute(
                        """
                        UPDATE news_sources
                        SET status = 'ERROR', last_attempt_at = ?, last_error = ?
                        WHERE id = ?
                        """,
                        (attempt_at, err_msg, src_id),
                    )
                log_event("news_engine", "ERROR", f"Failed to refresh {src_name}", {"url": src["url"], "error": err_msg})
                results.append({"id": src_id, "name": src_name, "status": "ERROR", "error": err_msg, "inserted": 0})

    return {
        "status": "COMPLETED",
        "refreshed_at": now,
        "inserted": total_inserted,
        "duplicates_skipped": total_duplicates,
        "sources": results,
    }


def query_news(
    *,
    is_replay: bool = False,
    category: str | None = None,
    source_id: str | None = None,
    sentiment: str | None = None,
    symbol: str | None = None,
    search: str | None = None,
    limit: int = 50,
) -> list[dict[str, Any]]:
    clauses = ["is_replay = ?"]
    params: list[Any] = [1 if is_replay else 0]
    if category and category != "ALL":
        clauses.append("category = ?")
        params.append(category)
    if source_id and source_id != "ALL":
        clauses.append("source_id = ?")
        params.append(source_id)
    if sentiment and sentiment != "ALL":
        clauses.append("sentiment = ?")
        params.append(sentiment)
    if symbol:
        clauses.append("symbols_json LIKE ?")
        params.append(f'%"{symbol.upper()}"%')
    if search:
        clauses.append("(LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(companies_json) LIKE ?)")
        like = f"%{search.strip().lower()}%"
        params.extend([like, like, like])

    params.append(min(max(limit, 1), 200))
    sql = f"SELECT * FROM news_articles WHERE {' AND '.join(clauses)} ORDER BY published_at DESC LIMIT ?"

    import json

    with db_session() as conn:
        rows = conn.execute(sql, params).fetchall()
    items = []
    for r in rows:
        d = dict(r)
        d["companies"] = json.loads(d.pop("companies_json", "[]") or "[]")
        d["symbols"] = json.loads(d.pop("symbols_json", "[]") or "[]")
        d["sectors"] = json.loads(d.pop("sectors_json", "[]") or "[]")
        d["is_replay"] = bool(d["is_replay"])
        items.append(d)
    return items


def get_news_sources() -> list[dict[str, Any]]:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM news_sources ORDER BY enabled DESC, name ASC").fetchall()
    return [dict(r) | {"enabled": bool(r["enabled"])} for r in rows]
