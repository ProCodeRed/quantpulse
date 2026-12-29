# QuantPulse AI — Self-Trainable Stock Entry & Exit Predictor

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)
![scikit-learn](https://img.shields.io/badge/ML-scikit--learn-F7931E?logo=scikitlearn&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)

> **Disclaimer:** QuantPulse AI is an educational machine-learning & full-stack engineering showcase. Signals, entry/exit prices, and backtest results are strictly for research and demonstration purposes — **not financial or investment advice**.

## Key Features

- **Current Portfolio Tracker (`/portfolio`)** — Track real **US & Indian (NSE/BSE)** holdings with **5s SSE live quote streaming**, Day P&L, unrealized P&L, USD/INR FX normalization, allocation donut chart, ATR stop-loss/take-profit alerts, ML guidance, and CSV export. Supports optional low-latency **Finnhub** (US) and **Twelve Data** (NSE/BSE) API keys with automatic Yahoo Finance fallback.
- **Entry / Exit Signal Engine (`BUY` / `HOLD` / `SELL`)** — Predicts directional swing setups with class probabilities and **ATR-calibrated Entry, Stop-Loss (`1.8×ATR`), Take-Profit (`3.2×ATR`), and Risk:Reward** ratios.
- **16 Engineered Technical Features** — Returns (`1/3/5/10d`), EMA spreads (`9/21/50`), RSI-14 + RSI delta, normalized MACD & histogram, Bollinger Band position & width, ATR volatility %, volume z-score, and intraday range.
- **Self-Trainable ML Pipeline** — Train **Random Forest**, **Gradient Boosting**, or **Extra Trees** classifiers on demand with strict **chronological 80/20 splits** (preventing look-ahead bias).
- **Champion vs. Challenger Model Registry** — Persists versioned `.joblib` artifacts, tracks **Accuracy, Macro Precision, Recall, F1, 3×3 Confusion Matrix, and Feature Importances**, auto-promotes only when F1 meets the gate (or force-promote), and supports one-click **rollback / activation**.
- **Feed New Training Data Live**
  - **CSV Upload:** Upload `Date, Open, High, Low, Close, Volume` files for existing or brand-new custom tickers (`INFY.NS`, `TSLA`, etc.) with optional **auto-retrain**.
  - **Yahoo Finance Live Sync:** Pull fresh daily candles (`6mo` / `1y` / `2y`) with `yfinance` and trigger automatic retraining.
- **Interactive Backtest Lab** — Simulates capital with configurable confidence thresholds, stop-loss %, take-profit %, and lookback window against **Buy & Hold**, reporting Return %, Win Rate %, Max Drawdown %, Sharpe Ratio, equity curve, and full trade log.
- **Full-Stack Production Architecture** — JWT + `bcrypt` auth, SQLAlchemy ORM (PostgreSQL 16 in Docker/Render + zero-config SQLite locally), dark/light terminal UI, GitHub Actions CI, Docker Compose, Render blueprint, and Vercel config.

## Demo Credentials

- **Email:** `demo@quantpulse.ai`
- **Password:** `QuantPulse123!`

On first startup, QuantPulse seeds 5 US & NSE stocks (`AAPL`, `NVDA`, `MSFT`, `RELIANCE.NS`, `TCS.NS` — 1,900 OHLCV bars) and automatically trains the initial `v1` Random Forest model.

## Running Locally

### Option A: Docker Compose (PostgreSQL 16 + FastAPI + Next.js)

```bash
docker compose up --build
```

### Option B: Local Dev (Zero-config SQLite)

```bash
# Terminal 1 — FastAPI ML backend (http://localhost:8000/docs)
cd backend
./.venv/bin/uvicorn app.main:app --reload --port 8000

# Terminal 2 — Next.js frontend (http://localhost:3000)
cd frontend
npm run dev
```

### Run Tests

```bash
cd backend
./.venv/bin/python -m unittest discover -s tests -v
```

## Key API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Status, DB driver (`sqlite`/`postgresql`), active model version |
| `POST` | `/api/auth/register` / `/login` | JWT authentication |
| `GET` | `/api/overview` | Active champion model, signal counts, ticker matrix, recent runs |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/portfolio` | Current holdings tracker with live P&L & ML guidance (+ `/export.csv`) |
| `GET` | `/api/symbols/{ticker}/analyze` | OHLCV + indicators + BUY/HOLD/SELL probability series + reasons |
| `POST` | `/api/symbols/{ticker}/backtest` | Strategy vs. Buy & Hold simulation with trade log |
| `POST` | `/api/data/upload-csv` | Upload custom OHLCV CSV + optional auto-retrain |
| `POST` | `/api/data/sync-live` | Pull live Yahoo Finance candles + optional auto-retrain |
| `GET` | `/api/models` & `/api/models/runs` | Model version registry & training audit log |
| `POST` | `/api/models/train` | Train a new model version with custom horizon & thresholds |
| `POST` | `/api/models/{id}/activate` | Promote or roll back to any saved `.joblib` version |

## Deployment (Render + Vercel)

1. Push to GitHub (`ProCodeRed/quantpulse`).
2. Deploy `backend/` + PostgreSQL using [`render.yaml`](render.yaml) (Render **New → Blueprint**).
3. Deploy `frontend/` on **Vercel** with Root Directory `frontend` and `NEXT_PUBLIC_API_URL=https://<your-render-url>`.
4. Set Render's `CORS_ORIGINS` to your exact Vercel URL (no trailing slash).
