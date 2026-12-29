import csv
import io
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import yfinance as yf
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..ml_engine import analyze_symbol, get_active_model
from ..models import PortfolioPosition, PriceBar, Symbol, TrainingRun, User
from ..schemas import PortfolioSummaryOut, PositionCreate, PositionOut, PositionUpdate
from .data import _normalize_df, _upsert_bars

router = APIRouter(prefix="/api/portfolio", tags=["Portfolio"])

_QUOTE_CACHE: dict[str, tuple[float, float, float | None]] = {}
_CACHE_LOCK = threading.Lock()
_CACHE_TTL_SECONDS = 15.0


def _fetch_live_quote(ticker: str) -> tuple[float, float | None] | None:
    """Return (last_price, prev_close) using Yahoo Finance fast_info with 15s cache."""
    now = time.monotonic()
    with _CACHE_LOCK:
        cached = _QUOTE_CACHE.get(ticker)
        if cached and (now - cached[0]) < _CACHE_TTL_SECONDS:
            return cached[1], cached[2]
    try:
        fi = yf.Ticker(ticker).fast_info
        last_p = fi.get("lastPrice") or fi.get("last_price")
        prev_c = fi.get("previousClose") or fi.get("previous_close")
        if last_p is None or float(last_p) <= 0:
            return None
        last_val = round(float(last_p), 2)
        prev_val = round(float(prev_c), 2) if prev_c and float(prev_c) > 0 else None
        with _CACHE_LOCK:
            _QUOTE_CACHE[ticker] = (now, last_val, prev_val)
        return last_val, prev_val
    except Exception:
        return None


def _try_sync_symbol_live(db: Session, ticker_clean: str, preferred_currency: str | None = None) -> tuple[Symbol | None, int]:
    """Fetch live OHLCV candles from Yahoo Finance for a ticker and upsert into DB."""
    try:
        yf_ticker = yf.Ticker(ticker_clean)
        hist = yf_ticker.history(period="1y", auto_adjust=False)
        if hist is None or hist.empty:
            return None, 0
        rows = _normalize_df(hist.reset_index())
    except Exception:
        return None, 0

    sym = db.query(Symbol).filter(Symbol.ticker == ticker_clean).first()
    if not sym:
        inferred_market = "NSE" if ticker_clean.endswith(".NS") else "BSE" if ticker_clean.endswith(".BO") else "US"
        inferred_currency = (
            "INR"
            if inferred_market in ("NSE", "BSE")
            else (preferred_currency.upper() if preferred_currency else "USD")
        )
        short_name = ticker_clean
        try:
            info = yf_ticker.info or {}
            short_name = str(info.get("shortName") or info.get("longName") or ticker_clean)[:120]
            if not preferred_currency and info.get("currency"):
                inferred_currency = str(info["currency"]).upper()[:10]
        except Exception:
            pass

        sym = Symbol(
            ticker=ticker_clean,
            name=short_name,
            market=inferred_market,
            sector="Equity",
            currency=inferred_currency,
        )
        db.add(sym)
        db.commit()
        db.refresh(sym)

    ingested = _upsert_bars(db, sym, rows, source="yfinance")
    db.add(
        TrainingRun(
            ticker=ticker_clean,
            action="yfinance_sync",
            rows_ingested=ingested,
            promoted=False,
            summary=f"Auto-synced {ingested} live candles for portfolio holding {ticker_clean}.",
        )
    )
    db.commit()
    return sym, ingested


def _to_usd(amount: float, currency: str, usd_to_inr: float) -> float:
    if currency.upper() == "INR":
        return amount / max(usd_to_inr, 1.0)
    return amount


def _build_recommendation(
    signal: str,
    pnl_pct: float,
    current_price: float,
    stop_loss: float | None,
    take_profit: float | None,
    has_ml_data: bool,
) -> tuple[str, str]:
    if not has_ml_data:
        return "Sync data for ML signal", "neutral"
    if stop_loss is not None and current_price <= stop_loss:
        return "Stop-Loss Breached — Review Exit", "warning"
    if take_profit is not None and current_price >= take_profit:
        return "Target Reached — Lock Profit", "bullish"
    if signal == "SELL":
        return ("Trim / Lock Profit" if pnl_pct > 2 else "Exit Warning — Cut Risk"), "warning"
    if signal == "BUY":
        return ("Average Down / Add" if pnl_pct < -2 else "Scale In / Strong Hold"), "bullish"
    return "Hold Position", "neutral"


def _compute_portfolio(
    db: Session,
    user: User,
    usd_to_inr: float = 84.0,
    live: bool = False,
) -> PortfolioSummaryOut:
    positions = (
        db.query(PortfolioPosition)
        .filter(PortfolioPosition.user_id == user.id)
        .order_by(PortfolioPosition.created_at.asc())
        .all()
    )
    mv = get_active_model(db)
    symbols_by_ticker = {s.ticker: s for s in db.query(Symbol).all()}

    live_quotes: dict[str, tuple[float, float | None]] = {}
    if live and positions:
        unique_tickers = sorted({p.ticker for p in positions})
        with ThreadPoolExecutor(max_workers=min(6, len(unique_tickers))) as pool:
            results = list(pool.map(_fetch_live_quote, unique_tickers))
        for t, q in zip(unique_tickers, results):
            if q is not None:
                live_quotes[t] = q

    enriched: list[dict] = []
    total_mv_usd = 0.0
    total_cost_usd = 0.0
    total_day_pnl_usd = 0.0
    live_count = 0
    exit_alerts = add_signals = hold_count = 0

    for pos in positions:
        sym = symbols_by_ticker.get(pos.ticker)
        has_ml = False
        name = pos.ticker
        currency = pos.currency.upper()
        current_price = pos.avg_buy_price
        prev_close: float | None = None
        quote_source = "avg_cost"
        signal = "HOLD"
        confidence = 0.0
        stop_loss = None
        take_profit = None
        rsi_14 = None

        if sym:
            name = sym.name
            currency = sym.currency.upper()
            summary, _, _ = analyze_symbol(db, sym, mv, series_limit=2)
            if summary.last_close is not None:
                has_ml = mv is not None
                current_price = summary.last_close
                if summary.day_change_pct is not None and abs(1 + summary.day_change_pct / 100) > 1e-6:
                    prev_close = round(summary.last_close / (1 + summary.day_change_pct / 100), 2)
                quote_source = "db_bar"
                signal = summary.signal
                confidence = summary.confidence
                stop_loss = summary.stop_loss
                take_profit = summary.take_profit
                rsi_14 = summary.rsi_14

        if pos.ticker in live_quotes:
            lq_price, lq_prev = live_quotes[pos.ticker]
            current_price = lq_price
            if lq_prev is not None:
                prev_close = lq_prev
            quote_source = "live_quote"
            live_count += 1

        day_change_pct = (
            round(((current_price - prev_close) / prev_close) * 100, 2)
            if prev_close and prev_close > 0
            else None
        )
        day_pnl = (current_price - prev_close) * pos.shares if prev_close and prev_close > 0 else 0.0
        total_day_pnl_usd += _to_usd(day_pnl, currency, usd_to_inr)

        cost_basis = pos.shares * pos.avg_buy_price
        market_value = pos.shares * current_price
        pnl = market_value - cost_basis
        pnl_pct = (pnl / max(cost_basis, 1e-9)) * 100

        cost_usd = _to_usd(cost_basis, currency, usd_to_inr)
        mv_usd = _to_usd(market_value, currency, usd_to_inr)
        total_cost_usd += cost_usd
        total_mv_usd += mv_usd

        rec, alert = _build_recommendation(signal, pnl_pct, current_price, stop_loss, take_profit, has_ml)
        if alert == "warning":
            exit_alerts += 1
        elif signal == "BUY":
            add_signals += 1
        else:
            hold_count += 1

        enriched.append(
            {
                "pos": pos,
                "name": name,
                "currency": currency,
                "current_price": current_price,
                "prev_close": prev_close,
                "day_change_pct": day_change_pct,
                "day_pnl": day_pnl,
                "quote_source": quote_source,
                "cost_basis": cost_basis,
                "market_value": market_value,
                "cost_usd": cost_usd,
                "mv_usd": mv_usd,
                "pnl": pnl,
                "pnl_pct": pnl_pct,
                "signal": signal,
                "confidence": confidence,
                "stop_loss": stop_loss,
                "take_profit": take_profit,
                "rsi_14": rsi_14,
                "recommendation": rec,
                "alert_level": alert,
                "has_ml_data": has_ml,
            }
        )

    out_positions: list[PositionOut] = []
    for item in enriched:
        pos = item["pos"]
        alloc = (item["mv_usd"] / max(total_mv_usd, 1e-9)) * 100 if total_mv_usd > 0 else 0.0
        out_positions.append(
            PositionOut(
                id=pos.id,
                ticker=pos.ticker,
                name=item["name"],
                currency=item["currency"],
                shares=round(pos.shares, 4),
                avg_buy_price=round(pos.avg_buy_price, 2),
                buy_date=pos.buy_date,
                notes=pos.notes,
                current_price=round(item["current_price"], 2),
                prev_close=item["prev_close"],
                day_change_pct=item["day_change_pct"],
                day_pnl=round(item["day_pnl"], 2),
                quote_source=item["quote_source"],
                cost_basis=round(item["cost_basis"], 2),
                market_value=round(item["market_value"], 2),
                market_value_usd=round(item["mv_usd"], 2),
                cost_basis_usd=round(item["cost_usd"], 2),
                unrealized_pnl=round(item["pnl"], 2),
                unrealized_pnl_pct=round(item["pnl_pct"], 2),
                allocation_pct=round(alloc, 1),
                signal=item["signal"],
                confidence=round(item["confidence"], 4),
                stop_loss=item["stop_loss"],
                take_profit=item["take_profit"],
                rsi_14=item["rsi_14"],
                recommendation=item["recommendation"],
                alert_level=item["alert_level"],
                has_ml_data=item["has_ml_data"],
                created_at=pos.created_at,
                updated_at=pos.updated_at,
            )
        )

    total_pnl_usd = total_mv_usd - total_cost_usd
    total_ret_pct = (total_pnl_usd / max(total_cost_usd, 1e-9)) * 100 if total_cost_usd > 0 else 0.0

    return PortfolioSummaryOut(
        base_currency="USD",
        usd_to_inr_rate=usd_to_inr,
        total_positions=len(out_positions),
        total_cost_basis_usd=round(total_cost_usd, 2),
        total_market_value_usd=round(total_mv_usd, 2),
        total_unrealized_pnl_usd=round(total_pnl_usd, 2),
        total_day_pnl_usd=round(total_day_pnl_usd, 2),
        total_return_pct=round(total_ret_pct, 2),
        exit_alerts_count=exit_alerts,
        add_signals_count=add_signals,
        hold_count=hold_count,
        live_quotes_enabled=live,
        live_quotes_count=live_count,
        as_of=datetime.now(timezone.utc),
        active_model_version=mv.version_tag if mv else None,
        positions=out_positions,
    )


@router.get("", response_model=PortfolioSummaryOut)
def get_portfolio(
    usd_to_inr: float = Query(84.0, ge=10.0, le=200.0),
    live: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _compute_portfolio(db, current_user, usd_to_inr=usd_to_inr, live=live)


@router.post("", response_model=PortfolioSummaryOut, status_code=status.HTTP_201_CREATED)
def add_position(
    payload: PositionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticker_clean = payload.ticker.strip().upper()
    sym = db.query(Symbol).filter(Symbol.ticker == ticker_clean).first()
    if not sym:
        sym, _ = _try_sync_symbol_live(db, ticker_clean, preferred_currency=payload.currency)

    inferred_currency = (
        sym.currency.upper()
        if sym
        else (
            payload.currency.upper()
            if payload.currency
            else ("INR" if ticker_clean.endswith(".NS") or ticker_clean.endswith(".BO") else "USD")
        )
    )

    pos = PortfolioPosition(
        user_id=current_user.id,
        ticker=ticker_clean,
        shares=payload.shares,
        avg_buy_price=payload.avg_buy_price,
        currency=inferred_currency,
        buy_date=payload.buy_date,
        notes=payload.notes.strip(),
    )
    db.add(pos)
    db.commit()
    return _compute_portfolio(db, current_user)


@router.post("/{position_id}/sync", response_model=PortfolioSummaryOut)
def sync_position_live(
    position_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pos = (
        db.query(PortfolioPosition)
        .filter(PortfolioPosition.id == position_id, PortfolioPosition.user_id == current_user.id)
        .first()
    )
    if not pos:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Position not found.")

    sym, ingested = _try_sync_symbol_live(db, pos.ticker, preferred_currency=pos.currency)
    if not sym or ingested == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No live candles found on Yahoo Finance for '{pos.ticker}'. For Indian NSE stocks, use '.NS' (e.g., INFY.NS).",
        )
    pos.currency = sym.currency.upper()
    db.commit()
    return _compute_portfolio(db, current_user)


@router.patch("/{position_id}", response_model=PortfolioSummaryOut)
def update_position(
    position_id: int,
    payload: PositionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pos = (
        db.query(PortfolioPosition)
        .filter(PortfolioPosition.id == position_id, PortfolioPosition.user_id == current_user.id)
        .first()
    )
    if not pos:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Position not found.")
    if payload.shares is not None:
        pos.shares = payload.shares
    if payload.avg_buy_price is not None:
        pos.avg_buy_price = payload.avg_buy_price
    if payload.currency is not None:
        pos.currency = payload.currency.upper()
    if "buy_date" in payload.model_fields_set:
        pos.buy_date = payload.buy_date
    if payload.notes is not None:
        pos.notes = payload.notes.strip()
    db.commit()
    return _compute_portfolio(db, current_user)


@router.delete("/{position_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_position(
    position_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    pos = (
        db.query(PortfolioPosition)
        .filter(PortfolioPosition.id == position_id, PortfolioPosition.user_id == current_user.id)
        .first()
    )
    if not pos:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Position not found.")
    db.delete(pos)
    db.commit()


@router.get("/export.csv")
def export_portfolio_csv(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    summary = _compute_portfolio(db, current_user)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Ticker", "Name", "Currency", "Shares", "AvgBuyPrice", "CurrentPrice",
        "CostBasis", "MarketValue", "UnrealizedPnL", "UnrealizedPnLPct",
        "AllocationPct", "MLSignal", "Confidence", "StopLoss", "TakeProfit", "Recommendation",
    ])
    for p in summary.positions:
        writer.writerow([
            p.ticker, p.name, p.currency, p.shares, p.avg_buy_price, p.current_price,
            p.cost_basis, p.market_value, p.unrealized_pnl, p.unrealized_pnl_pct,
            p.allocation_pct, p.signal, p.confidence, p.stop_loss, p.take_profit, p.recommendation,
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="quantpulse-portfolio.csv"'},
    )
