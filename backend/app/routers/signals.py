import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..ml_engine import (
    analyze_symbol,
    get_active_model,
    run_backtest,
    serialize_model_version,
)
from ..models import PriceBar, Symbol, TrainingRun, User, WatchlistItem
from ..schemas import (
    BacktestOut,
    BacktestRequest,
    OverviewOut,
    SymbolSignalSummary,
    TickerAnalysisOut,
    TrainingRunOut,
)

router = APIRouter(prefix="/api", tags=["Signals & Backtesting"])


def _get_symbol_or_404(db: Session, ticker: str) -> Symbol:
    sym = db.query(Symbol).filter(Symbol.ticker == ticker.strip().upper()).first()
    if not sym:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Symbol '{ticker}' not found.")
    return sym


@router.get("/overview", response_model=OverviewOut)
def get_overview(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    mv = get_active_model(db)
    symbols = db.query(Symbol).order_by(Symbol.ticker.asc()).all()
    watched_ids = {
        w.symbol_id
        for w in db.query(WatchlistItem).filter(WatchlistItem.user_id == current_user.id).all()
    }
    total_bars = db.query(PriceBar).count()

    summaries: list[SymbolSignalSummary] = []
    buy_count = hold_count = sell_count = 0
    for sym in symbols:
        summary, _, _ = analyze_symbol(db, sym, mv, in_watchlist=sym.id in watched_ids, series_limit=1)
        summaries.append(summary)
        if summary.signal == "BUY":
            buy_count += 1
        elif summary.signal == "SELL":
            sell_count += 1
        else:
            hold_count += 1

    runs = (
        db.query(TrainingRun)
        .order_by(TrainingRun.created_at.desc(), TrainingRun.id.desc())
        .limit(8)
        .all()
    )

    return OverviewOut(
        active_model=serialize_model_version(mv) if mv else None,
        total_symbols=len(symbols),
        total_bars=total_bars,
        buy_count=buy_count,
        hold_count=hold_count,
        sell_count=sell_count,
        symbols=summaries,
        recent_runs=[TrainingRunOut.model_validate(r) for r in runs],
    )


@router.get("/symbols", response_model=list[SymbolSignalSummary])
def list_symbols(
    watchlist_only: bool = Query(False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    mv = get_active_model(db)
    watched_ids = {
        w.symbol_id
        for w in db.query(WatchlistItem).filter(WatchlistItem.user_id == current_user.id).all()
    }
    symbols = db.query(Symbol).order_by(Symbol.ticker.asc()).all()
    out: list[SymbolSignalSummary] = []
    for sym in symbols:
        is_watched = sym.id in watched_ids
        if watchlist_only and not is_watched:
            continue
        summary, _, _ = analyze_symbol(db, sym, mv, in_watchlist=is_watched, series_limit=1)
        out.append(summary)
    return out


@router.get("/symbols/{ticker}/analyze", response_model=TickerAnalysisOut)
def analyze_ticker(
    ticker: str,
    days: int = Query(160, ge=30, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sym = _get_symbol_or_404(db, ticker)
    mv = get_active_model(db)
    if not mv:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active ML model trained yet.")
    is_watched = (
        db.query(WatchlistItem)
        .filter(WatchlistItem.user_id == current_user.id, WatchlistItem.symbol_id == sym.id)
        .first()
        is not None
    )
    summary, reasons, series = analyze_symbol(db, sym, mv, in_watchlist=is_watched, series_limit=days)
    return TickerAnalysisOut(
        summary=summary,
        model_version=mv.version_tag,
        algorithm=mv.algorithm,
        reasons=reasons,
        series=series,
    )


@router.post("/symbols/{ticker}/backtest", response_model=BacktestOut)
def backtest_ticker(
    ticker: str,
    payload: BacktestRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sym = _get_symbol_or_404(db, ticker)
    mv = get_active_model(db)
    if not mv:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active ML model trained yet.")
    try:
        return run_backtest(db, sym, mv, payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post("/watchlist/{ticker}/toggle")
def toggle_watchlist(
    ticker: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sym = _get_symbol_or_404(db, ticker)
    existing = (
        db.query(WatchlistItem)
        .filter(WatchlistItem.user_id == current_user.id, WatchlistItem.symbol_id == sym.id)
        .first()
    )
    if existing:
        db.delete(existing)
        db.commit()
        return {"ticker": sym.ticker, "in_watchlist": False}
    db.add(WatchlistItem(user_id=current_user.id, symbol_id=sym.id))
    db.commit()
    return {"ticker": sym.ticker, "in_watchlist": True}


@router.get("/symbols/{ticker}/export.csv")
def export_symbol_csv(
    ticker: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sym = _get_symbol_or_404(db, ticker)
    bars = (
        db.query(PriceBar)
        .filter(PriceBar.symbol_id == sym.id)
        .order_by(PriceBar.bar_date.asc())
        .all()
    )
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "Open", "High", "Low", "Close", "Volume", "Source"])
    for b in bars:
        writer.writerow([b.bar_date.isoformat(), b.open, b.high, b.low, b.close, b.volume, b.source])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{sym.ticker.lower()}-ohlcv.csv"'},
    )


@router.delete("/symbols/{ticker}", status_code=status.HTTP_204_NO_CONTENT)
def delete_symbol(
    ticker: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sym = _get_symbol_or_404(db, ticker)
    db.delete(sym)
    db.commit()
