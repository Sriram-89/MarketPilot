"""
Multi-Agent AI Investigation Orchestrator for MARKETPILOT.
Implements 7 distinct, functional specialist agents:
  1. MarketIntelligenceAgent
  2. NewsIntelligenceAgent
  3. EconomicIntelligenceAgent
  4. CybersecurityIntelligenceAgent
  5. BusinessIntelligenceAgent
  6. AnomalyDetectionAgent
  7. OrchestratorAgent (Chief Intelligence Agent)

Every finding is tagged with epistemic provenance:
  - VERIFIED FACT
  - SOURCE-REPORTED CLAIM
  - AI-GENERATED INFERENCE
  - AI-GENERATED HYPOTHESIS

Correlation is never equated with causation.
"""

import json
import uuid
from typing import Any

from app.config import get_settings
from app.db import db_session, get_app_setting, log_event, utc_now_iso
from app.reference_data import CYBER_SCAM_ADVISORIES, MACRO_INDICATORS_REFERENCE, STOCK_MAP, STOCK_REGISTRY
from app.services.ai_provider import ai_provider
from app.services.anomaly_detection import analyze_symbol_anomalies
from app.services.market_data import market_data_service
from app.services.news_engine import query_news


def _make_trace(agent_name: str, role: str, status: str, summary: str, findings: list[str], data_mode: str) -> dict[str, Any]:
    return {
        "agent": agent_name,
        "role": role,
        "status": status,
        "summary": summary,
        "findings": findings,
        "data_mode": data_mode,
        "executed_at": utc_now_iso(),
    }


def run_watchtower_scan(
    symbols: list[str] | None = None,
    replay_mode: bool = False,
    auto_investigate: bool = True,
    price_z_threshold: float | None = None,
    volume_z_threshold: float | None = None,
    volatility_ratio_threshold: float | None = None,
) -> dict[str, Any]:
    """
    Autonomous Market Watchtower scan:
    Retrieves market data -> Runs statistical anomaly detection (Pandas/NumPy/Isolation Forest)
    -> Persists alerts -> Optionally triggers Multi-Agent Investigations for HIGH/CRITICAL anomalies.
    """
    settings = get_settings()
    cfg = get_app_setting("watchtower_config", {})
    p_thr = float(price_z_threshold if price_z_threshold is not None else cfg.get("price_zscore_threshold", settings.marketpilot_zscore_price_threshold))
    v_thr = float(volume_z_threshold if volume_z_threshold is not None else cfg.get("volume_zscore_threshold", settings.marketpilot_zscore_volume_threshold))
    vol_thr = float(volatility_ratio_threshold if volatility_ratio_threshold is not None else cfg.get("volatility_ratio_threshold", settings.marketpilot_volatility_ratio_threshold))

    target_symbols = [s.upper() for s in symbols] if symbols else [s["symbol"] for s in STOCK_REGISTRY]
    scan_results: list[dict[str, Any]] = []
    alerts_created: list[dict[str, Any]] = []
    investigations_triggered: list[str] = []

    for sym in target_symbols:
        series = market_data_service.get_series(sym, replay_mode=replay_mode)
        if series.get("data_mode") == "UNAVAILABLE" or not series.get("history"):
            continue
        analysis = analyze_symbol_anomalies(
            symbol=sym,
            history=series["history"],
            price_z_threshold=p_thr,
            volume_z_threshold=v_thr,
            volatility_ratio_threshold=vol_thr,
        )
        scan_results.append(
            {
                "symbol": sym,
                "name": series["name"],
                "sector": series["sector"],
                "price": series["price"],
                "change_pct": series["change_pct"],
                "volume": series["volume"],
                "data_mode": series["data_mode"],
                "source": series["source"],
                "is_anomaly": analysis["is_anomaly"],
                "severity": analysis["severity"],
                "alert_types": analysis["alert_types"],
                "metrics": analysis["metrics"],
                "explanation": analysis["explanation"],
            }
        )

        if analysis["is_anomaly"]:
            alert_id = str(uuid.uuid4())
            now = utc_now_iso()
            primary_type = analysis["alert_types"][0]
            title = (
                f"{'HISTORICAL REPLAY: ' if replay_mode else ''}"
                f"{sym} — {primary_type.replace('_', ' ').title()} ({series['change_pct']:+.2f}%)"
            )
            with db_session() as conn:
                # Avoid duplicate identical alert in the same scan mode for the same day
                existing = conn.execute(
                    """
                    SELECT id, investigation_id FROM market_alerts
                    WHERE symbol = ? AND is_replay = ? AND alert_type = ? AND status IN ('OPEN', 'INVESTIGATING')
                    ORDER BY detected_at DESC LIMIT 1
                    """,
                    (sym, 1 if replay_mode else 0, primary_type),
                ).fetchone()
                if existing:
                    alert_id = existing["id"]
                    if existing["investigation_id"]:
                        continue
                else:
                    conn.execute(
                        """
                        INSERT INTO market_alerts (
                            id, symbol, company_name, sector, alert_type, severity,
                            title, explanation, metrics_json, data_mode, source,
                            detected_at, status, is_replay
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?)
                        """,
                        (
                            alert_id,
                            sym,
                            series["name"],
                            series["sector"],
                            primary_type,
                            analysis["severity"],
                            title,
                            analysis["explanation"],
                            json.dumps(analysis["metrics"]),
                            series["data_mode"],
                            series["source"],
                            now,
                            1 if replay_mode else 0,
                        ),
                    )
                    alerts_created.append(
                        {
                            "id": alert_id,
                            "symbol": sym,
                            "severity": analysis["severity"],
                            "title": title,
                            "data_mode": series["data_mode"],
                        }
                    )

            if auto_investigate and analysis["severity"] in {"HIGH", "CRITICAL"}:
                inv = run_investigation_sync(
                    symbol=sym,
                    alert_id=alert_id,
                    trigger_type="HISTORICAL_REPLAY" if replay_mode else "AUTO_ALERT",
                    replay_mode=replay_mode,
                    precomputed_series=series,
                    precomputed_anomaly=analysis,
                )
                investigations_triggered.append(inv["id"])

    log_event(
        "watchtower",
        "INFO",
        f"Scan completed ({'REPLAY' if replay_mode else 'STANDARD'})",
        {
            "symbols_scanned": len(scan_results),
            "anomalies_found": sum(1 for r in scan_results if r["is_anomaly"]),
            "alerts_created": len(alerts_created),
            "investigations_triggered": len(investigations_triggered),
        },
    )

    return {
        "scanned_at": utc_now_iso(),
        "is_replay": replay_mode,
        "thresholds": {
            "price_zscore_threshold": p_thr,
            "volume_zscore_threshold": v_thr,
            "volatility_ratio_threshold": vol_thr,
        },
        "symbols_scanned": len(scan_results),
        "anomalies_detected": sum(1 for r in scan_results if r["is_anomaly"]),
        "alerts_created": alerts_created,
        "investigations_triggered": investigations_triggered,
        "results": sorted(scan_results, key=lambda r: r["metrics"].get("composite_score", 0), reverse=True),
    }


def run_investigation_sync(
    symbol: str,
    alert_id: str | None = None,
    trigger_type: str = "MANUAL",
    replay_mode: bool = False,
    user_id: str | None = None,
    user_question: str | None = None,
    precomputed_series: dict[str, Any] | None = None,
    precomputed_anomaly: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Executes all 7 specialist agents synchronously (deterministic core)
    and stores a fully structured, evidence-linked investigation report.
    """
    sym = symbol.upper()
    series = precomputed_series or market_data_service.get_series(sym, replay_mode=replay_mode)
    meta = STOCK_MAP.get(sym)
    company_name = series.get("name", sym)
    sector = series.get("sector", "Unknown")
    data_mode = series.get("data_mode", "HISTORICAL")

    # AGENT 1: Market Intelligence Agent
    history = series.get("history", [])
    recent_5 = history[-5:] if len(history) >= 5 else history
    ret_5d = 0.0
    if len(recent_5) >= 2 and recent_5[0]["close"]:
        ret_5d = round(((recent_5[-1]["close"] - recent_5[0]["close"]) / recent_5[0]["close"]) * 100.0, 2)
    market_trace = _make_trace(
        "Market Intelligence Agent",
        "Price, volume, historical range & index context",
        "COMPLETED",
        f"{sym} closed at ₹{series.get('price', 0):,.2f} ({series.get('change_pct', 0):+.2f}% 1D, {ret_5d:+.2f}% 5D) on volume {series.get('volume', 0):,}.",
        [
            f"VERIFIED FACT: Latest observed close is ₹{series.get('price', 0):,.2f} (prev close ₹{series.get('previous_close', 0):,.2f}).",
            f"VERIFIED FACT: Period range ₹{series.get('range_low', 0):,.2f} – ₹{series.get('range_high', 0):,.2f}.",
            f"Source: {series.get('source', 'Unknown')} [{data_mode}].",
        ],
        data_mode,
    )

    # AGENT 6: Anomaly Detection Agent
    anomaly = precomputed_anomaly or analyze_symbol_anomalies(sym, history)
    a_metrics = anomaly.get("metrics", {})
    anomaly_trace = _make_trace(
        "Anomaly Detection Agent",
        "Statistical Z-score, volatility & Isolation Forest scoring",
        "COMPLETED",
        f"Severity: {anomaly['severity']}. {anomaly['explanation']}",
        [
            f"Price Z-score: {a_metrics.get('price_zscore', 0):+.2f}σ | Volume Z-score: {a_metrics.get('volume_zscore', 0):+.2f}σ",
            f"Volume ratio vs 20D avg: {a_metrics.get('volume_ratio', 1):.2f}× | Volatility ratio (5D/30D): {a_metrics.get('volatility_ratio', 1):.2f}×",
            f"Isolation Forest anomaly index: {a_metrics.get('isolation_forest_score', 0):.1f}/100 ({'OUTLIER' if a_metrics.get('isolation_forest_outlier') else 'NORMAL'})",
        ],
        data_mode,
    )

    # AGENT 2: News Intelligence Agent (News-to-market correlation)
    sym_news = query_news(is_replay=replay_mode, symbol=sym, limit=8)
    if len(sym_news) < 4:
        # Check sector-level / market news as secondary context
        all_news = query_news(is_replay=replay_mode, limit=25)
        for art in all_news:
            if art["id"] in {n["id"] for n in sym_news}:
                continue
            if sector in art.get("sectors", []) or art.get("category") in {"Macro", "Regulation"}:
                sym_news.append(art)
            if len(sym_news) >= 8:
                break

    direct_news_count = sum(1 for n in sym_news if sym in n.get("symbols", []))
    news_trace = _make_trace(
        "News Intelligence Agent",
        "News retrieval, entity mapping & sentiment correlation",
        "COMPLETED",
        f"Retrieved {len(sym_news)} potentially relevant articles ({direct_news_count} directly naming {sym}).",
        [
            f"{n['category']} [{n['sentiment']}] — {n['title'][:100]} ({n['source_name']})"
            for n in sym_news[:4]
        ] or ["No matching articles found in the current news store for this symbol."],
        "HISTORICAL" if replay_mode else (sym_news[0]["data_mode"] if sym_news else "UNAVAILABLE"),
    )

    # AGENT 3: Economic Intelligence Agent
    macro_hits = [m for m in MACRO_INDICATORS_REFERENCE if sector in m["impact_sectors"] and m["value"] is not None]
    econ_trace = _make_trace(
        "Economic Intelligence Agent",
        "RBI policy, inflation, GDP & macro linkage",
        "COMPLETED",
        f"Matched {len(macro_hits)} official macro indicators linked to the {sector} sector (reference archive).",
        [
            f"{m['name']}: {m['value']}{m['unit']} ({m['reference_period']}, pub {m['publication_date']})"
            for m in macro_hits[:4]
        ] or ["No sector-specific macro indicator changes flagged in the reference dataset."],
        "HISTORICAL",
    )

    # AGENT 4: Cybersecurity Intelligence Agent
    cyber_news = [n for n in sym_news if n.get("category") == "Cybersecurity"]
    if not cyber_news:
        cyber_all = query_news(is_replay=replay_mode, category="Cybersecurity", limit=5)
        cyber_news = [n for n in cyber_all if sector in n.get("sectors", []) or sym in n.get("symbols", [])]
    cyber_advisories = [a for a in CYBER_SCAM_ADVISORIES if sector in a["affected_sectors"]]
    cyber_trace = _make_trace(
        "Cybersecurity Intelligence Agent",
        "Public cyber incidents, phishing & breach risk review",
        "COMPLETED",
        (
            f"Found {len(cyber_news)} sector/company cyber news item(s) and {len(cyber_advisories)} public advisory notice(s)."
            if (cyber_news or cyber_advisories)
            else f"No confirmed company-specific cybersecurity breaches found for {sym} in monitored public sources."
        ),
        [
            f"Public advisory [{a['verification']}]: {a['title']}" for a in cyber_advisories[:2]
        ] + [
            f"Cyber feed [{n['source_name']}]: {n['title'][:90]}" for n in cyber_news[:2]
        ] or ["No public cyber disclosures linked to this symbol."],
        "HISTORICAL" if replay_mode else ("DELAYED" if cyber_news else "HISTORICAL"),
    )

    # AGENT 5: Business Intelligence Agent
    risk_factors = (meta or {}).get("risk_factors", [])
    corp_news = [n for n in sym_news if n.get("category") in {"Earnings", "Corporate Action", "Regulation"}]
    biz_trace = _make_trace(
        "Business Intelligence Agent",
        "Company fundamentals, corporate actions & operational risk",
        "COMPLETED",
        f"{company_name} operates in {sector} (P/E ref: {series.get('pe_ratio') or 'N/A'}, MCap ref: ₹{series.get('market_cap_cr') or 'N/A'} Cr). Found {len(corp_news)} corporate/regulatory filing mention(s).",
        [f"Known structural risk: {r}" for r in risk_factors[:3]],
        "HISTORICAL",
    )

    # Build consolidated evidence items
    evidence_items: list[dict[str, Any]] = []
    for n in sym_news[:8]:
        is_direct = sym in n.get("symbols", [])
        evidence_items.append(
            {
                "id": n["id"],
                "type": "NEWS",
                "headline": n["title"],
                "source_name": n["source_name"],
                "published_at": n["published_at"],
                "url": n["canonical_url"],
                "summary": n["summary"],
                "category": n["category"],
                "sentiment": n["sentiment"],
                "company_association": "DIRECT SYMBOL MATCH" if is_direct else "SECTOR / MACRO CONTEXT",
                "relevance_explanation": n.get("ai_interpretation", ""),
                "evidence_classification": "SOURCE-REPORTED CLAIM",
                "data_mode": n["data_mode"],
            }
        )
    for adv in cyber_advisories[:2]:
        evidence_items.append(
            {
                "id": adv["id"],
                "type": "CYBER_ADVISORY",
                "headline": adv["title"],
                "source_name": adv["source"],
                "published_at": "Ongoing Public Advisory",
                "url": adv["source_url"],
                "summary": adv["summary"],
                "category": "Cybersecurity",
                "sentiment": "NEGATIVE",
                "company_association": f"SECTOR ADVISORY ({sector})",
                "relevance_explanation": adv["risk_note"],
                "evidence_classification": "VERIFIED FACT" if "CONFIRMED" in adv["verification"] else "SOURCE-REPORTED CLAIM",
                "data_mode": "HISTORICAL",
            }
        )

    # Conflict & uncertainty evaluation
    sentiments = {n["sentiment"] for n in sym_news if n.get("sentiment") in {"POSITIVE", "NEGATIVE"}}
    has_conflict = "POSITIVE" in sentiments and "NEGATIVE" in sentiments
    conflicts_note = (
        "Mixed sentiment detected across correlated articles (both POSITIVE and NEGATIVE items coexist); "
        "do not attribute the observed price movement to a single headline."
        if has_conflict
        else "No direct directional contradiction detected among retrieved articles, though information completeness remains bounded."
    )

    verified_facts = [
        f"{sym} ({company_name}) recorded a {series.get('change_pct', 0):+.2f}% price change to ₹{series.get('price', 0):,.2f} with volume {series.get('volume', 0):,} (source: {series.get('source')}, mode: {data_mode}).",
        f"Statistical detectors measured price Z-score {a_metrics.get('price_zscore', 0):+.2f}σ, volume Z-score {a_metrics.get('volume_zscore', 0):+.2f}σ, and Isolation Forest index {a_metrics.get('isolation_forest_score', 0):.1f}/100.",
    ]
    if macro_hits:
        verified_facts.append(
            f"Reference macro context: {macro_hits[0]['name']} at {macro_hits[0]['value']}{macro_hits[0]['unit']} ({macro_hits[0]['reference_period']}, {macro_hits[0]['source']})."
        )

    source_reported_claims = [
        f"{n['source_name']} ({n['published_at'][:10]}): \"{n['title']}\""
        for n in sym_news[:4]
    ] or ["No direct source-reported claims retrieved from active feeds."]

    ai_inferences = [
        f"Anomaly classification is {anomaly['severity']} based on statistical deviation from the 20-day rolling baseline.",
        conflicts_note,
    ]
    if cyber_news:
        ai_inferences.append(
            f"Cybersecurity headlines exist for the {sector} context; verify official company exchange disclosures before assuming an actual breach or financial loss."
        )

    ai_hypotheses = [
        f"Hypothesis A: Institutional rebalancing, block deals, or technical stop-loss/breakout flows could explain the volume ratio ({a_metrics.get('volume_ratio', 1):.2f}×) even without breaking news.",
        f"Hypothesis B: Sector-wide reaction to macro/rate expectations ({sector}) may be driving sympathy movement across peers.",
    ]
    if direct_news_count > 0:
        ai_hypotheses.insert(
            0,
            f"Hypothesis C: Market participants may be repricing {direct_news_count} recent headline(s) referencing {sym}. Co-occurrence does NOT prove causation.",
        )

    alternative_explanations = [
        "Index rebalancing, F&O expiry hedging, or passive ETF inflows/outflows.",
        "Peer read-through from global sector moves or currency (USD/INR) fluctuations.",
        "Undisclosed or delayed institutional block trades not yet captured in public RSS feeds.",
    ]

    uncertainties = [
        "Public RSS feeds do not provide full paid exchange filing feeds (NSE corporate API subscription disabled).",
        f"Market series mode is {data_mode}; intraday tick-level order book imbalance is not available.",
        "Sentiment classification uses deterministic lexical scoring unless GEMINI_API_KEY is configured."
        if not ai_provider.is_available
        else "LLM enrichment active; human verification of primary source links remains essential.",
    ]

    confidence_level = "HIGH" if (direct_news_count >= 2 and data_mode in {"LIVE", "DELAYED"}) else ("MEDIUM" if sym_news else "LOW")
    headline = (
        f"{'HISTORICAL REPLAY — ' if replay_mode else ''}"
        f"{sym}: {anomaly['severity']} anomaly review ({series.get('change_pct', 0):+.2f}%, "
        f"{len(sym_news)} correlated articles)"
    )

    orch_trace = _make_trace(
        "Chief Intelligence / Orchestrator Agent",
        "Task routing, evidence synthesis, conflict & uncertainty audit",
        "COMPLETED",
        f"Synthesized outputs from 6 specialist agents. Confidence: {confidence_level}. Conflict flagged: {'Yes' if has_conflict else 'No'}.",
        [
            f"Evidence items attached: {len(evidence_items)}",
            f"Provenance split: {len(verified_facts)} facts, {len(source_reported_claims)} claims, {len(ai_inferences)} inferences, {len(ai_hypotheses)} hypotheses.",
            "Causality safeguard enforced: co-occurring news is never stated as proven causation.",
        ],
        data_mode,
    )

    agent_traces = [market_trace, anomaly_trace, news_trace, econ_trace, cyber_trace, biz_trace, orch_trace]

    report = {
        "what_happened": f"{company_name} ({sym}) moved {series.get('change_pct', 0):+.2f}% to ₹{series.get('price', 0):,.2f} with trading volume at {a_metrics.get('volume_ratio', 1):.2f}× its 20-day average.",
        "why_flagged": anomaly["explanation"],
        "historical_behavior": (
            f"20-day baseline mean daily return: {a_metrics.get('baseline_mean_return_pct', 0):+.3f}% "
            f"(σ={a_metrics.get('baseline_std_return_pct', 0):.3f}%). "
            f"5-day realized volatility is {a_metrics.get('recent_volatility_5d', 0):.3f}% vs 30-day baseline {a_metrics.get('baseline_volatility_30d', 0):.3f}%."
        ),
        "relevant_developments": source_reported_claims,
        "verified_facts": verified_facts,
        "source_reported_claims": source_reported_claims,
        "ai_inferences": ai_inferences,
        "ai_hypotheses": ai_hypotheses,
        "alternative_explanations": alternative_explanations,
        "affected_entities": [s["symbol"] for s in STOCK_REGISTRY if s["sector"] == sector],
        "affected_sectors": [sector],
        "conflict_check": conflicts_note,
        "uncertainties": uncertainties,
        "user_question": user_question,
        "metrics": a_metrics,
        "ai_engine": ai_provider.status_label,
    }

    inv_id = str(uuid.uuid4())
    now = utc_now_iso()
    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO investigations (
                id, user_id, alert_id, symbol, company_name, sector, trigger_type,
                status, confidence_level, summary_headline, report_json,
                agent_traces_json, evidence_items_json, data_mode, is_replay,
                created_at, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                inv_id,
                user_id,
                alert_id,
                sym,
                company_name,
                sector,
                trigger_type,
                confidence_level,
                headline,
                json.dumps(report),
                json.dumps(agent_traces),
                json.dumps(evidence_items),
                data_mode,
                1 if replay_mode else 0,
                now,
                now,
            ),
        )
        if alert_id:
            conn.execute(
                "UPDATE market_alerts SET status = 'INVESTIGATING', investigation_id = ? WHERE id = ?",
                (inv_id, alert_id),
            )

    return {
        "id": inv_id,
        "alert_id": alert_id,
        "symbol": sym,
        "company_name": company_name,
        "sector": sector,
        "trigger_type": trigger_type,
        "status": "COMPLETED",
        "confidence_level": confidence_level,
        "summary_headline": headline,
        "report": report,
        "agent_traces": agent_traces,
        "evidence_items": evidence_items,
        "data_mode": data_mode,
        "is_replay": replay_mode,
        "created_at": now,
        "completed_at": now,
    }


def list_investigations(is_replay: bool | None = None, limit: int = 30) -> list[dict[str, Any]]:
    clauses = []
    params: list[Any] = []
    if is_replay is not None:
        clauses.append("is_replay = ?")
        params.append(1 if is_replay else 0)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(limit)
    with db_session() as conn:
        rows = conn.execute(
            f"SELECT * FROM investigations {where} ORDER BY created_at DESC LIMIT ?",
            params,
        ).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["report"] = json.loads(d.pop("report_json", "{}") or "{}")
        d["agent_traces"] = json.loads(d.pop("agent_traces_json", "[]") or "[]")
        d["evidence_items"] = json.loads(d.pop("evidence_items_json", "[]") or "[]")
        d["is_replay"] = bool(d["is_replay"])
        out.append(d)
    return out


def get_investigation(inv_id: str) -> dict[str, Any] | None:
    with db_session() as conn:
        r = conn.execute("SELECT * FROM investigations WHERE id = ?", (inv_id,)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["report"] = json.loads(d.pop("report_json", "{}") or "{}")
    d["agent_traces"] = json.loads(d.pop("agent_traces_json", "[]") or "[]")
    d["evidence_items"] = json.loads(d.pop("evidence_items_json", "[]") or "[]")
    d["is_replay"] = bool(d["is_replay"])
    return d


async def answer_assistant_question(question: str, replay_mode: bool = False, symbol: str | None = None) -> dict[str, Any]:
    """
    Context-grounded conversational AI Market Assistant.
    Uses actual platform DB data (alerts, investigations, news, macro, market quotes).
    Never invents prices or headlines.
    """
    q = question.strip()
    q_low = q.lower()

    # Identify mentioned stocks from verified registry
    matched_syms: list[str] = []
    if symbol and symbol.upper() in STOCK_MAP:
        matched_syms.append(symbol.upper())
    for s in STOCK_REGISTRY:
        if s["symbol"].lower() in q_low or any(a in q_low for a in s["aliases"]):
            if s["symbol"] not in matched_syms:
                matched_syms.append(s["symbol"])

    overview = market_data_service.get_overview(replay_mode=replay_mode)
    news_items = query_news(is_replay=replay_mode, symbol=matched_syms[0] if len(matched_syms) == 1 else None, limit=6)
    with db_session() as conn:
        alerts = [dict(r) for r in conn.execute(
            "SELECT symbol, severity, title, explanation, data_mode, detected_at FROM market_alerts WHERE is_replay = ? ORDER BY detected_at DESC LIMIT 5",
            (1 if replay_mode else 0,),
        ).fetchall()]
    invs = list_investigations(is_replay=replay_mode, limit=3)

    context_facts: list[str] = []
    citations: list[dict[str, str]] = []

    idx_line = ", ".join(f"{i['name']}: {i['price']:,.2f} ({i['change_pct']:+.2f}%, {i['data_mode']})" for i in overview["indices"][:3])
    context_facts.append(f"Indices: {idx_line}")

    if matched_syms:
        for sym in matched_syms[:2]:
            st = next((x for x in overview["stocks"] if x["symbol"] == sym), None)
            if st:
                context_facts.append(
                    f"{sym} ({st['name']}): ₹{st['price']:,.2f} ({st['change_pct']:+.2f}%), vol {st['volume']:,}, sector {st['sector']}, mode {st['data_mode']}."
                )

    for a in alerts[:3]:
        context_facts.append(f"Alert [{a['severity']}] {a['symbol']}: {a['title']} — {a['explanation'][:160]}")

    for n in news_items[:4]:
        context_facts.append(f"News [{n['category']}/{n['sentiment']}] {n['source_name']}: {n['title']}")
        citations.append({"title": n["title"], "source": n["source_name"], "url": n["canonical_url"], "mode": n["data_mode"]})

    # Try Gemini if configured
    if ai_provider.is_available:
        sys_prompt = (
            "You are MarketPilot Assistant, an evidence-grounded Indian financial market intelligence analyst. "
            "Use ONLY the provided platform context. Never invent prices, news, or causal claims. "
            "Clearly distinguish facts, reported claims, and hypotheses. Label replay/historical data transparently."
        )
        llm_prompt = f"Mode: {'HISTORICAL REPLAY' if replay_mode else 'LIVE/CURRENT'}\nPlatform Context:\n" + "\n".join(context_facts) + f"\n\nUser Question: {q}"
        llm_reply = await ai_provider.generate_text(llm_prompt, system_instruction=sys_prompt)
        if llm_reply:
            return {
                "answer": llm_reply,
                "engine": f"Gemini ({get_settings().gemini_model})",
                "data_mode": "HISTORICAL" if replay_mode else overview["data_mode"],
                "citations": citations,
                "matched_symbols": matched_syms,
            }

    # Deterministic, evidence-grounded response (zero hallucination)
    lines: list[str] = [
        f"**Data Mode:** `{'HISTORICAL REPLAY' if replay_mode else overview['data_mode']}` *(deterministic evidence-grounded assistant; configure `GEMINI_API_KEY` for generative synthesis)*",
        "",
    ]

    if "compare" in q_low and len(matched_syms) >= 2:
        s1 = next((x for x in overview["stocks"] if x["symbol"] == matched_syms[0]), None)
        s2 = next((x for x in overview["stocks"] if x["symbol"] == matched_syms[1]), None)
        if s1 and s2:
            lines.append(f"### Comparison: {s1['symbol']} vs {s2['symbol']}")
            lines.append(f"- **{s1['name']}** ({s1['sector']}): ₹{s1['price']:,.2f} ({s1['change_pct']:+.2f}%), Vol: {s1['volume']:,}, Ref P/E: {s1.get('pe_ratio', 'N/A')}")
            lines.append(f"- **{s2['name']}** ({s2['sector']}): ₹{s2['price']:,.2f} ({s2['change_pct']:+.2f}%), Vol: {s2['volume']:,}, Ref P/E: {s2.get('pe_ratio', 'N/A')}")
    elif "cyber" in q_low or "phishing" in q_low or "scam" in q_low or "breach" in q_low:
        cyber_news = query_news(is_replay=replay_mode, category="Cybersecurity", limit=4)
        lines.append("### Cybersecurity Intelligence Summary")
        lines.append(f"- Public advisories tracked: **{len(CYBER_SCAM_ADVISORIES)}** (including fake IPO apps, KYC phishing, and deepfake endorsements).")
        for cn in cyber_news[:3]:
            lines.append(f"- [{cn['data_mode']}] **{cn['source_name']}**: {cn['title']}")
        lines.append("- *Note:* Always separate confirmed company disclosures from unverified breach claims.")
    elif "sector" in q_low:
        lines.append("### Sector Performance Snapshot")
        for sec in sorted(overview["sectors"], key=lambda x: x["avg_change_pct"], reverse=True):
            lines.append(f"- **{sec['sector']}**: {sec['avg_change_pct']:+.2f}% avg ({sec['advancers']} adv / {sec['decliners']} dec)")
    elif ("flagged" in q_low or "alert" in q_low or "why" in q_low) and (matched_syms or alerts):
        target_alerts = [a for a in alerts if not matched_syms or a["symbol"] in matched_syms] or alerts
        lines.append("### Watchtower Alert Explanation")
        for a in target_alerts[:3]:
            lines.append(f"- **{a['symbol']} [{a['severity']}]**: {a['explanation']}")
        if invs:
            lines.append(f"\nLatest linked investigation: **{invs[0]['summary_headline']}** (Confidence: {invs[0]['confidence_level']}).")
    elif matched_syms:
        sym = matched_syms[0]
        st = next((x for x in overview["stocks"] if x["symbol"] == sym), None)
        if st:
            lines.append(f"### {st['name']} ({sym})")
            lines.append(f"- **Price:** ₹{st['price']:,.2f} ({st['change_pct']:+.2f}%), **Volume:** {st['volume']:,}, **Sector:** {st['sector']}")
            lines.append(f"- **Source:** {st['source']} (`{st['data_mode']}`)")
            if news_items:
                lines.append("\n**Correlated News Headlines:**")
                for n in news_items[:3]:
                    lines.append(f"- [{n['category']} / {n['sentiment']}] {n['title']} (*{n['source_name']}*)")
    else:
        lines.append("### Market Intelligence Snapshot")
        lines.append(f"- **Indices:** {idx_line}")
        lines.append(f"- **Active Watchtower Alerts:** {len(alerts)} | **Completed Investigations:** {len(invs)}")
        if alerts:
            lines.append(f"- **Top Alert:** {alerts[0]['title']} (`{alerts[0]['severity']}`)")
        if news_items:
            lines.append("\n**Recent Headlines:**")
            for n in news_items[:3]:
                lines.append(f"- [{n['category']}] {n['title']} (*{n['source_name']}*)")

    lines.append("\n*Reminder: MarketPilot separates verified facts from hypotheses and never provides investment advice or guaranteed returns.*")
    return {
        "answer": "\n".join(lines),
        "engine": "Deterministic Evidence Engine (Local)",
        "data_mode": "HISTORICAL" if replay_mode else overview["data_mode"],
        "citations": citations,
        "matched_symbols": matched_syms,
    }
