import os
import sys
from pathlib import Path

os.environ["MARKETPILOT_ENV"] = "test"
os.environ["MARKETPILOT_ENABLE_LIVE_FETCH"] = "false"
BACKEND_ROOT = Path(__file__).resolve().parents[1]
TEST_DB = BACKEND_ROOT / "test_marketpilot.db"
os.environ["MARKETPILOT_DB_PATH"] = str(TEST_DB)
sys.path.insert(0, str(BACKEND_ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.services.anomaly_detection import analyze_symbol_anomalies  # noqa: E402
from app.services.market_data import market_data_service  # noqa: E402
from app.services.news_engine import (  # noqa: E402
    analyze_sentiment,
    canonicalize_url,
    classify_article,
    content_fingerprint,
    extract_entities,
)


def setup_module():
    if TEST_DB.exists():
        TEST_DB.unlink()


def teardown_module():
    if TEST_DB.exists():
        try:
            TEST_DB.unlink()
        except Exception:
            pass


def test_canonical_url_and_dedup_hash():
    u1 = canonicalize_url("https://www.economictimes.indiatimes.com/markets/news/?utm_source=x&a=1#frag")
    u2 = canonicalize_url("https://economictimes.indiatimes.com/markets/news?a=1")
    assert u1 == u2
    assert content_fingerprint("HDFC Bank Q3 Net Profit Rises!", "et") == content_fingerprint(
        "hdfc bank q3 net profit rises", "et"
    )


def test_classification_entities_and_sentiment():
    cat = classify_article("CERT-In issues urgent ransomware advisory for Indian banks", "Phishing alert", "financial_rss")
    assert cat == "Cybersecurity"
    companies, symbols, sectors = extract_entities("TCS and Infosys win major European cloud deal", "Strong IT growth")
    assert "TCS" in symbols and "INFY" in symbols
    assert "Information Technology" in sectors
    sent, score = analyze_sentiment("Shares surge on record profit growth", "Strong beats")
    assert sent == "POSITIVE" and score > 0
    neg_sent, neg_score = analyze_sentiment("Major data breach and ransomware warning", "Risk of penalty")
    assert neg_sent == "NEGATIVE" and neg_score < 0


def test_statistical_anomaly_detection():
    series = market_data_service.get_series("HDFCBANK", replay_mode=True, force_refresh=True)
    assert series["data_mode"] == "HISTORICAL"
    res = analyze_symbol_anomalies("HDFCBANK", series["history"], price_z_threshold=1.8, volume_z_threshold=1.8)
    assert res["is_anomaly"] is True
    assert res["severity"] in {"MEDIUM", "HIGH", "CRITICAL"}
    assert "PRICE_ANOMALY" in res["alert_types"] or "VOLUME_SPIKE" in res["alert_types"]
    assert "isolation_forest_score" in res["metrics"]


def test_full_api_workflow():
    with TestClient(app) as client:
        # Health & System Status
        assert client.get("/api/health").status_code == 200
        st = client.get("/api/system/status")
        assert st.status_code == 200
        assert len(st.json()["external_integrations"]) >= 5

        # Market overview (Historical Replay mode strictly labeled HISTORICAL)
        ov = client.get("/api/market/overview?replay_mode=true")
        assert ov.status_code == 200
        ov_data = ov.json()
        assert ov_data["data_mode"] == "HISTORICAL"
        assert len(ov_data["indices"]) == 4
        assert len(ov_data["stocks"]) >= 15

        # Watchtower scan & auto-investigate
        scan = client.post(
            "/api/watchtower/scan",
            json={"symbols": ["HDFCBANK", "TCS"], "replay_mode": True, "auto_investigate": True, "price_zscore_threshold": 1.8},
        )
        assert scan.status_code == 200
        assert scan.json()["anomalies_detected"] >= 1

        # Investigations list & structure
        invs = client.get("/api/investigations?replay_mode=true").json()["investigations"]
        assert len(invs) >= 1
        first = invs[0]
        assert len(first["agent_traces"]) == 7
        assert "verified_facts" in first["report"]
        assert "ai_hypotheses" in first["report"]
        assert len(first["evidence_items"]) >= 1

        # Manual investigation
        man = client.post("/api/investigations/run", json={"symbol": "INFY", "replay_mode": True, "question": "Check risks"})
        assert man.status_code == 200
        assert man.json()["symbol"] == "INFY"

        # Invalid symbol returns 404
        assert client.get("/api/market/series/NOTAREALSYMBOL").status_code == 404

        # News replay isolated from live
        replay_news = client.get("/api/news?replay_mode=true").json()
        live_news = client.get("/api/news?replay_mode=false").json()
        assert replay_news["count"] >= 4
        assert all(a["data_mode"] == "HISTORICAL" for a in replay_news["articles"])
        assert live_news["count"] == 0

        # Macro & Cyber & Business
        macro = client.get("/api/macro?replay_mode=true").json()
        assert any(i["id"] == "rbi_repo_rate" for i in macro["indicators"])
        assert any(i["data_mode"] == "UNAVAILABLE" for i in macro["indicators"])

        cyber = client.get("/api/cyber?replay_mode=true").json()
        assert len(cyber["advisories"]) >= 3

        biz = client.get("/api/business/profiles?replay_mode=true").json()
        assert len(biz["profiles"]) >= 15

        # Assistant grounded Q&A
        ask = client.post("/api/assistant/ask", json={"question": "Why was HDFCBANK flagged?", "replay_mode": True})
        assert ask.status_code == 200
        assert "HDFCBANK" in ask.json()["answer"]

        # Auth register + login + /me
        reg = client.post("/api/auth/register", json={"email": "analyst@marketpilot.test", "password": "password123", "full_name": "Test Analyst"})
        assert reg.status_code == 200
        token = reg.json()["access_token"]
        me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["user"]["email"] == "analyst@marketpilot.test"
        assert client.get("/api/auth/me").status_code == 401

        # Portfolio CRUD
        add_h = client.post("/api/portfolio/holdings", json={"symbol": "INFY", "quantity": 5, "avg_buy_price": 1800})
        assert add_h.status_code == 200
        hid = add_h.json()["id"]
        pf = client.get("/api/portfolio?replay_mode=true").json()
        assert pf["summary"]["total_value"] > 0
        assert client.delete(f"/api/portfolio/holdings/{hid}").status_code == 200

        # Watchlists CRUD
        wl = client.post("/api/watchlists", json={"name": "IT Focus", "description": "Tech stocks"})
        assert wl.status_code == 200
        wid = wl.json()["id"]
        assert client.post(f"/api/watchlists/{wid}/items", json={"symbol": "TCS"}).status_code == 200
        assert client.delete(f"/api/watchlists/{wid}/items/TCS").status_code == 200
