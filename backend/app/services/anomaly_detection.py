"""
Statistical Anomaly Detection Engine (Python: Pandas, NumPy, Scikit-learn).
Does NOT rely on LLMs for mathematical detection.
Implements:
- Rolling price-return Z-score
- Rolling trading-volume Z-score
- Historical vs recent volatility ratio
- Multivariate Isolation Forest anomaly scoring
"""

from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest


def analyze_symbol_anomalies(
    symbol: str,
    history: list[dict[str, Any]],
    price_z_threshold: float = 2.0,
    volume_z_threshold: float = 2.0,
    volatility_ratio_threshold: float = 1.6,
    lookback: int = 20,
) -> dict[str, Any]:
    if not history or len(history) < max(lookback + 2, 15):
        return {
            "symbol": symbol,
            "is_anomaly": False,
            "severity": "NONE",
            "alert_types": [],
            "metrics": {},
            "explanation": "Insufficient historical observations for statistical baseline comparison.",
        }

    df = pd.DataFrame(history).copy()
    df["close"] = pd.to_numeric(df["close"], errors="coerce")
    df["volume"] = pd.to_numeric(df["volume"], errors="coerce").fillna(0.0)
    df["high"] = pd.to_numeric(df["high"], errors="coerce").fillna(df["close"])
    df["low"] = pd.to_numeric(df["low"], errors="coerce").fillna(df["close"])
    df = df.dropna(subset=["close"])

    df["return_pct"] = df["close"].pct_change() * 100.0
    df["intraday_range_pct"] = ((df["high"] - df["low"]) / df["close"].replace(0, np.nan)) * 100.0
    df = df.dropna(subset=["return_pct"]).reset_index(drop=True)

    if len(df) < lookback + 1:
        return {
            "symbol": symbol,
            "is_anomaly": False,
            "severity": "NONE",
            "alert_types": [],
            "metrics": {},
            "explanation": "Insufficient return observations after preprocessing.",
        }

    baseline = df.iloc[-(lookback + 1) : -1]
    latest = df.iloc[-1]

    ret_mean = float(baseline["return_pct"].mean())
    ret_std = float(baseline["return_pct"].std(ddof=1)) or 1e-6
    price_z = float((latest["return_pct"] - ret_mean) / ret_std)

    vol_mean = float(baseline["volume"].mean())
    vol_std = float(baseline["volume"].std(ddof=1))
    if vol_mean > 0 and vol_std > 0:
        vol_z = float((latest["volume"] - vol_mean) / vol_std)
        vol_ratio = float(latest["volume"] / vol_mean)
    else:
        vol_z = 0.0
        vol_ratio = 1.0

    # Volatility comparison: 5-day realized std vs 30-day baseline std
    recent_vol = float(df["return_pct"].tail(5).std(ddof=1)) or 0.0
    long_vol = float(df["return_pct"].iloc[:-1].tail(30).std(ddof=1)) or 1e-6
    vol_regime_ratio = float(recent_vol / long_vol)

    # Multivariate Isolation Forest on return, volume ratio, and intraday range
    feat_df = pd.DataFrame(
        {
            "ret": df["return_pct"].fillna(0.0),
            "vol_norm": (df["volume"] / (df["volume"].rolling(20, min_periods=5).mean().replace(0, np.nan))).fillna(1.0),
            "range_pct": df["intraday_range_pct"].fillna(0.0),
        }
    )
    iso_score = 0.0
    iso_flag = False
    try:
        iso = IsolationForest(n_estimators=100, contamination=0.06, random_state=42)
        preds = iso.fit_predict(feat_df.values)
        scores = iso.decision_function(feat_df.values)
        iso_flag = bool(preds[-1] == -1)
        # Convert decision_function (lower = more anomalous) to intuitive 0..100 anomaly index
        iso_score = float(np.clip((0.15 - scores[-1]) * 300.0, 0.0, 100.0))
    except Exception:
        iso_score = 0.0
        iso_flag = False

    alert_types: list[str] = []
    reasons: list[str] = []

    if abs(price_z) >= price_z_threshold:
        direction = "surge" if price_z > 0 else "drop"
        alert_types.append("PRICE_ANOMALY")
        reasons.append(
            f"Daily return of {latest['return_pct']:+.2f}% shows a Z-score of {price_z:+.2f} "
            f"(exceeds ±{price_z_threshold:.1f}σ baseline threshold), indicating an unusual price {direction}."
        )

    if vol_z >= volume_z_threshold and vol_mean > 0:
        alert_types.append("VOLUME_SPIKE")
        reasons.append(
            f"Trading volume ({int(latest['volume']):,}) is {vol_ratio:.2f}× the {lookback}-day average "
            f"({int(vol_mean):,}), Z-score {vol_z:+.2f} (threshold {volume_z_threshold:.1f}σ)."
        )

    if vol_regime_ratio >= volatility_ratio_threshold:
        alert_types.append("VOLATILITY_EXPANSION")
        reasons.append(
            f"5-day realized volatility ({recent_vol:.2f}%) is {vol_regime_ratio:.2f}× the 30-day baseline "
            f"({long_vol:.2f}%), exceeding {volatility_ratio_threshold:.1f}× threshold."
        )

    if iso_flag and iso_score >= 55.0:
        alert_types.append("MULTIVARIATE_OUTLIER")
        reasons.append(
            f"Isolation Forest flagged the latest price/volume/range profile as a multivariate outlier "
            f"(anomaly index {iso_score:.1f}/100)."
        )

    is_anomaly = len(alert_types) > 0

    severity = "NONE"
    composite = abs(price_z) * 0.45 + max(0.0, vol_z) * 0.35 + max(0.0, vol_regime_ratio - 1.0) * 1.2
    if is_anomaly:
        if composite >= 3.2 or abs(price_z) >= 3.2 or (len(alert_types) >= 3):
            severity = "CRITICAL"
        elif composite >= 2.3 or abs(price_z) >= 2.6 or len(alert_types) >= 2:
            severity = "HIGH"
        elif composite >= 1.5 or abs(price_z) >= 2.0:
            severity = "MEDIUM"
        else:
            severity = "LOW"

    metrics = {
        "latest_return_pct": round(float(latest["return_pct"]), 3),
        "baseline_mean_return_pct": round(ret_mean, 3),
        "baseline_std_return_pct": round(ret_std, 3),
        "price_zscore": round(price_z, 2),
        "latest_volume": int(latest["volume"]),
        "avg_volume_20d": int(vol_mean),
        "volume_ratio": round(vol_ratio, 2),
        "volume_zscore": round(vol_z, 2),
        "recent_volatility_5d": round(recent_vol, 3),
        "baseline_volatility_30d": round(long_vol, 3),
        "volatility_ratio": round(vol_regime_ratio, 2),
        "isolation_forest_score": round(iso_score, 1),
        "isolation_forest_outlier": iso_flag,
        "intraday_range_pct": round(float(latest["intraday_range_pct"]), 2),
        "composite_score": round(composite, 2),
    }

    explanation = (
        " ".join(reasons)
        if reasons
        else f"Activity within normal statistical bounds (price Z={price_z:+.2f}, volume Z={vol_z:+.2f}, Isolation Forest={iso_score:.1f}/100)."
    )

    return {
        "symbol": symbol,
        "is_anomaly": is_anomaly,
        "severity": severity,
        "alert_types": alert_types,
        "metrics": metrics,
        "explanation": explanation,
    }
