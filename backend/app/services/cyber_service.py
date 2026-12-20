"""
Cybersecurity Intelligence Centre Service.
Combines publicly documented Indian financial scam/phishing advisories
with live/replay cybersecurity news items. Public information only.
"""

from typing import Any

from app.reference_data import CYBER_SCAM_ADVISORIES, STOCK_REGISTRY
from app.services.news_engine import query_news


def get_cyber_intelligence(replay_mode: bool = False) -> dict[str, Any]:
    cyber_news = query_news(is_replay=replay_mode, category="Cybersecurity", limit=25)
    # Build sector risk posture from public advisories & matched news
    sector_exposure: dict[str, dict[str, Any]] = {}
    for s in STOCK_REGISTRY:
        sec = s["sector"]
        entry = sector_exposure.setdefault(sec, {"sector": sec, "companies": [], "incident_mentions": 0, "advisory_count": 0})
        entry["companies"].append(s["symbol"])

    for adv in CYBER_SCAM_ADVISORIES:
        for sec in adv["affected_sectors"]:
            if sec in sector_exposure:
                sector_exposure[sec]["advisory_count"] += 1

    for art in cyber_news:
        for sec in art.get("sectors", []):
            if sec in sector_exposure:
                sector_exposure[sec]["incident_mentions"] += 1

    return {
        "advisories": CYBER_SCAM_ADVISORIES,
        "incident_feed": cyber_news,
        "sector_exposure": sorted(sector_exposure.values(), key=lambda x: x["advisory_count"] + x["incident_mentions"], reverse=True),
        "is_replay": replay_mode,
        "data_mode": "HISTORICAL" if replay_mode else ("LIVE" if any(n["data_mode"] == "LIVE" for n in cyber_news) else "DELAYED" if cyber_news else "HISTORICAL"),
        "disclaimer": "All cybersecurity intelligence is derived exclusively from public advisories and news feeds. Always distinguish verified company disclosures from unverified third-party claims.",
    }
