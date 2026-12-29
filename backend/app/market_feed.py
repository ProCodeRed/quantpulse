"""Multi-market low-latency quote engine for US & Indian (NSE/BSE) equities.

Provider priority (auto-selected per ticker, falls back cleanly if keys are unset):
- US tickers (no .NS/.BO): Finnhub real-time REST -> Yahoo Finance fast_info
- Indian tickers (.NS/.BO): Twelve Data quote -> Yahoo Finance fast_info
"""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Optional

import httpx
import yfinance as yf

from .config import settings


@dataclass
class LiveQuote:
    price: float
    prev_close: Optional[float]
    source: str  # finnhub_live | twelvedata_live | yfinance_live


_QUOTE_CACHE: dict[str, tuple[float, LiveQuote]] = {}
_CACHE_LOCK = threading.Lock()


def _is_indian_ticker(ticker: str) -> bool:
    t = ticker.upper()
    return t.endswith(".NS") or t.endswith(".BO")


def _fetch_finnhub(ticker: str) -> Optional[LiveQuote]:
    if not settings.FINNHUB_API_KEY or _is_indian_ticker(ticker):
        return None
    try:
        r = httpx.get(
            "https://finnhub.io/api/v1/quote",
            params={"symbol": ticker.upper(), "token": settings.FINNHUB_API_KEY},
            timeout=4.0,
        )
        r.raise_for_status()
        data = r.json()
        price = float(data.get("c") or 0)
        prev = float(data.get("pc") or 0)
        if price <= 0:
            return None
        return LiveQuote(
            price=round(price, 2),
            prev_close=round(prev, 2) if prev > 0 else None,
            source="finnhub_live",
        )
    except Exception:
        return None


def _fetch_twelvedata(ticker: str) -> Optional[LiveQuote]:
    if not settings.TWELVEDATA_API_KEY:
        return None
    t = ticker.upper()
    params: dict[str, str] = {"apikey": settings.TWELVEDATA_API_KEY}
    if t.endswith(".NS"):
        params["symbol"] = t[:-3]
        params["exchange"] = "NSE"
    elif t.endswith(".BO"):
        params["symbol"] = t[:-3]
        params["exchange"] = "BSE"
    else:
        params["symbol"] = t

    try:
        r = httpx.get("https://api.twelvedata.com/quote", params=params, timeout=4.5)
        r.raise_for_status()
        data = r.json()
        if data.get("status") == "error":
            return None
        price = float(data.get("close") or data.get("price") or 0)
        prev = float(data.get("previous_close") or 0)
        if price <= 0:
            return None
        return LiveQuote(
            price=round(price, 2),
            prev_close=round(prev, 2) if prev > 0 else None,
            source="twelvedata_live",
        )
    except Exception:
        return None


def _fetch_yfinance(ticker: str) -> Optional[LiveQuote]:
    try:
        fi = yf.Ticker(ticker).fast_info
        last_p = fi.get("lastPrice") or fi.get("last_price")
        prev_c = fi.get("previousClose") or fi.get("previous_close")
        if last_p is None or float(last_p) <= 0:
            return None
        return LiveQuote(
            price=round(float(last_p), 2),
            prev_close=round(float(prev_c), 2) if prev_c and float(prev_c) > 0 else None,
            source="yfinance_live",
        )
    except Exception:
        return None


def fetch_quote(ticker: str) -> Optional[LiveQuote]:
    key = ticker.upper()
    now = time.monotonic()
    ttl = max(1.0, settings.QUOTE_CACHE_TTL_SECONDS)

    with _CACHE_LOCK:
        cached = _QUOTE_CACHE.get(key)
        if cached and (now - cached[0]) < ttl:
            return cached[1]

    quote: Optional[LiveQuote] = None
    if _is_indian_ticker(key):
        quote = _fetch_twelvedata(key) or _fetch_yfinance(key)
    else:
        quote = _fetch_finnhub(key) or _fetch_yfinance(key)

    if quote is not None:
        with _CACHE_LOCK:
            _QUOTE_CACHE[key] = (now, quote)
    return quote


def fetch_quotes_batch(tickers: list[str]) -> dict[str, LiveQuote]:
    unique = sorted({t.upper() for t in tickers if t})
    if not unique:
        return {}
    out: dict[str, LiveQuote] = {}
    with ThreadPoolExecutor(max_workers=min(8, len(unique))) as pool:
        results = list(pool.map(fetch_quote, unique))
    for t, q in zip(unique, results):
        if q is not None:
            out[t] = q
    return out


def active_feed_summary() -> dict[str, str]:
    return {
        "us_feed": "finnhub" if settings.FINNHUB_API_KEY else "yfinance",
        "india_feed": "twelvedata" if settings.TWELVEDATA_API_KEY else "yfinance",
    }
