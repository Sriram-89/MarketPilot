import os
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    marketpilot_env: str = "development"
    marketpilot_log_level: str = "INFO"
    marketpilot_host: str = "127.0.0.1"
    marketpilot_port: int = 8000
    marketpilot_cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    marketpilot_cors_origin_regex: str = r"^https://.*\.netlify\.app$"

    marketpilot_jwt_secret: str = "dev-only-marketpilot-change-in-production-secret-key-2026"
    marketpilot_jwt_expire_minutes: int = 1440

    marketpilot_db_path: str = str(BACKEND_DIR / "marketpilot.db")

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"
    openai_api_key: str = ""

    alpha_vantage_api_key: str = ""
    twelve_data_api_key: str = ""
    truedata_api_key: str = ""

    marketpilot_news_refresh_seconds: int = 300
    marketpilot_enable_live_fetch: bool = True
    marketpilot_request_timeout_seconds: int = 10
    marketpilot_max_feed_retries: int = 2

    marketpilot_watchtower_interval_seconds: int = 180
    marketpilot_zscore_price_threshold: float = 2.0
    marketpilot_zscore_volume_threshold: float = 2.0
    marketpilot_volatility_ratio_threshold: float = 1.6

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.marketpilot_cors_origins.split(",") if o.strip() and o.strip() != "*"]

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key.strip())

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url.strip() and self.supabase_anon_key.strip())

    @property
    def resolved_db_path(self) -> Path:
        p = Path(self.marketpilot_db_path)
        if not p.is_absolute():
            p = ROOT_DIR / p
        p.parent.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
