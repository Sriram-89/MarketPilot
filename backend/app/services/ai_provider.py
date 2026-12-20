"""
Configurable LLM provider integration (Google Gemini REST API).
Gracefully falls back to deterministic, evidence-grounded processing
when GEMINI_API_KEY is not configured or an API call fails.
"""

from typing import Any
import httpx

from app.config import get_settings


class AIProvider:
    def __init__(self) -> None:
        self.settings = get_settings()

    @property
    def is_available(self) -> bool:
        return self.settings.gemini_configured

    @property
    def status_label(self) -> str:
        if self.settings.gemini_configured:
            return f"CONFIGURED (Gemini: {self.settings.gemini_model})"
        return "FALLBACK (Deterministic — GEMINI_API_KEY not set)"

    async def generate_text(self, prompt: str, system_instruction: str = "", timeout: float = 15.0) -> str | None:
        if not self.settings.gemini_configured:
            return None
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.settings.gemini_model}:generateContent?key={self.settings.gemini_api_key}"
        )
        payload: dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 1024},
        }
        if system_instruction:
            payload["systemInstruction"] = {"parts": [{"text": system_instruction}]}

        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                resp = await client.post(url, json=payload)
                resp.raise_for_status()
                data = resp.json()
                candidates = data.get("candidates") or []
                if not candidates:
                    return None
                parts = candidates[0].get("content", {}).get("parts", [])
                return "".join(p.get("text", "") for p in parts).strip() or None
        except Exception:
            return None


ai_provider = AIProvider()
