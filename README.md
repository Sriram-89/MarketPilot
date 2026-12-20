# MARKETPILOT
**Autonomous AI Financial Market Intelligence & Investigation Platform (NSE / BSE)**

> Beyond Market Monitoring. Into Market Intelligence.

## Quick Start (Windows PowerShell)

Run both servers with one script:

```powershell
.\start-marketpilot.ps1
```

Or run them manually in two terminals:

### 1. Backend (FastAPI + Python 3.12)
```powershell
cd backend
$env:PYTHONPATH = "."
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
API docs: `http://127.0.0.1:8000/docs`

### 2. Frontend (React + TypeScript + Vite + Tailwind)
```powershell
cd frontend
npm run dev
```
Web UI: `http://127.0.0.1:5173`

## Hackathon Demonstration Workflow

1. Open `http://127.0.0.1:5173`.
2. In the top header, toggle between:
   - **Live / Auto**: Attempts live Yahoo Finance delayed NSE/BSE quotes and live public RSS feeds (ET, Mint, Business Standard, RBI, SEBI, The Hacker News, BleepingComputer, CERT-In).
   - **Replay Demo**: Clearly labeled `HISTORICAL` replay archive so the full **Monitor → Detect → Alert → Investigate → Collect Evidence → Analyse → Report** pipeline works deterministically offline or online.
3. Go to **Market Watchtower** → adjust Z-score / volatility thresholds → click **Scan Watchlist Now** / **Run Historical Replay Scan**.
4. Inspect generated anomalies (Price Z-score, Volume Z-score, Volatility ratio, Isolation Forest score).
5. Open **Investigations** → review the **7-Agent Execution Trace**, epistemic separation (**Verified Facts** vs **Source-Reported Claims** vs **AI-Generated Inferences** vs **AI-Generated Hypotheses**), alternative explanations, uncertainties, and clickable source evidence.
6. Explore **News Intelligence** (live feed + source health table + Fact/Interpretation/Hypothesis expander), **Cybersecurity Centre**, **Business Intelligence** (with **RBI & Macro Indicators** tab), **AI Assistant**, **Portfolio Analysis**, **Watchlists**, and **Settings**.

## Environment Variables
Copy `.env.example` to `.env` to configure optional integrations:
- `GEMINI_API_KEY`: Enables Google Gemini synthesis for news and the AI Assistant (falls back cleanly to deterministic evidence processing when blank).
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Optional migration to Supabase PostgreSQL + Auth using `supabase/schema.sql` (includes RLS policies).

## Automated Tests
```powershell
backend\.venv\Scripts\python.exe -m pytest backend\tests\test_marketpilot.py -v
npm --prefix frontend run build
```
