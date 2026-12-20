"""
RBI & Macroeconomic Intelligence Service.
Strictly separates reference period from publication date, flags provisional/revised
estimates, and honestly marks unavailable live indicators as UNAVAILABLE.
"""

from typing import Any

from app.db import utc_now_iso
from app.reference_data import MACRO_INDICATORS_REFERENCE
from app.services.news_engine import query_news


def get_macro_overview(replay_mode: bool = False) -> dict[str, Any]:
    now = utc_now_iso()
    indicators = []
    for item in MACRO_INDICATORS_REFERENCE:
        indicators.append(
            item
            | {
                "last_retrieval_at": now,
                "is_replay": replay_mode,
            }
        )

    macro_news = query_news(is_replay=replay_mode, category="Macro", limit=15)
    reg_news = query_news(is_replay=replay_mode, category="Regulation", limit=10)

    return {
        "data_mode": "HISTORICAL",
        "note": (
            "Official reference macroeconomic indicators (RBI / MoSPI). "
            "Publication dates are distinguished from measured reference periods. "
            "Live automated statistical API feeds require external subscriptions where unavailable."
        ),
        "last_retrieval_at": now,
        "indicators": indicators,
        "macro_news": macro_news,
        "regulatory_news": reg_news,
    }
