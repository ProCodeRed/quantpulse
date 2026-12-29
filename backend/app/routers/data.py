import io
from datetime import date

import pandas as pd
import yfinance as yf
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..database import get_db
from ..ml_engine import train_and_register_model
from ..models import PriceBar, Symbol, TrainingRun, User
from ..schemas import IngestResultOut, LiveSyncRequest

router = APIRouter(prefix="/api/data", tags=["Data Ingestion & Retraining"])


def _upsert_bars(db: Session, symbol: Symbol, rows: list[dict], source: str) -> int:
    existing_by_date = {
        b.bar_date: b
        for b in db.query(PriceBar).filter(PriceBar.symbol_id == symbol.id).all()
    }
    count = 0
    for r in rows:
        d: date = r["bar_date"]
        bar = existing_by_date.get(d)
        if bar:
            bar.open = r["open"]
            bar.high = r["high"]
            bar.low = r["low"]
            bar.close = r["close"]
            bar.volume = r["volume"]
            bar.source = source
        else:
            db.add(PriceBar(symbol_id=symbol.id, source=source, **r))
        count += 1
    db.commit()
    return count


def _normalize_df(df: pd.DataFrame) -> list[dict]:
    cols_map = {str(c).strip().lower(): c for c in df.columns}
    required = ["date", "open", "high", "low", "close"]
    missing = [r for r in required if r not in cols_map]
    if missing:
        raise ValueError(f"CSV is missing required columns: {', '.join(missing)}. Expected Date, Open, High, Low, Close, Volume.")

    vol_col = cols_map.get("volume") or cols_map.get("vol")
    parsed_rows: list[dict] = []
    for _, row in df.iterrows():
        try:
            d = pd.to_datetime(row[cols_map["date"]]).date()
            o = float(row[cols_map["open"]])
            h = float(row[cols_map["high"]])
            l = float(row[cols_map["low"]])
            c = float(row[cols_map["close"]])
            v = float(row[vol_col]) if vol_col and pd.notna(row[vol_col]) else 0.0
            if o <= 0 or h <= 0 or l <= 0 or c <= 0:
                continue
            parsed_rows.append(
                {
                    "bar_date": d,
                    "open": round(o, 4),
                    "high": round(max(h, o, c), 4),
                    "low": round(min(l, o, c), 4),
                    "close": round(c, 4),
                    "volume": max(0.0, round(v, 0)),
                }
            )
        except Exception:
            continue
    if not parsed_rows:
        raise ValueError("No valid OHLCV rows could be parsed from the file.")
    return parsed_rows


@router.get("/sample-csv")
def download_sample_csv():
    sample = (
        "Date,Open,High,Low,Close,Volume\n"
        "2026-10-01,210.50,214.20,209.80,213.40,34210000\n"
        "2026-10-02,213.80,216.10,212.10,215.70,31890000\n"
        "2026-10-05,215.40,216.00,211.30,212.00,29550000\n"
        "2026-10-06,212.10,215.90,211.50,215.10,36020000\n"
    )
    return StreamingResponse(
        iter([sample]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="quantpulse-sample-ohlcv.csv"'},
    )


@router.post("/upload-csv", response_model=IngestResultOut)
async def upload_csv(
    ticker: str = Form(...),
    name: str = Form(""),
    market: str = Form("Custom"),
    sector: str = Form("Custom"),
    currency: str = Form("USD"),
    auto_retrain: bool = Form(settings.AUTO_RETRAIN_ON_INGEST),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticker_clean = ticker.strip().upper()
    if not ticker_clean:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ticker is required.")

    raw_bytes = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(raw_bytes))
        rows = _normalize_df(df)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Could not read CSV file. Check encoding and headers.")

    sym = db.query(Symbol).filter(Symbol.ticker == ticker_clean).first()
    if not sym:
        sym = Symbol(
            ticker=ticker_clean,
            name=name.strip() or ticker_clean,
            market=market.strip() or "Custom",
            sector=sector.strip() or "Custom",
            currency=currency.strip().upper() or "USD",
        )
        db.add(sym)
        db.commit()
        db.refresh(sym)

    ingested = _upsert_bars(db, sym, rows, source="csv")
    total_bars = db.query(PriceBar).filter(PriceBar.symbol_id == sym.id).count()

    retrained = False
    new_version = None
    promoted = False
    msg = f"Ingested {ingested} rows for {ticker_clean} ({total_bars} total bars)."

    db.add(
        TrainingRun(
            ticker=ticker_clean,
            action="csv_upload",
            rows_ingested=ingested,
            promoted=False,
            summary=msg,
        )
    )
    db.commit()

    if auto_retrain:
        try:
            mv, promoted, _ = train_and_register_model(
                db,
                trigger_reason=f"auto_csv:{ticker_clean}",
                trained_by=current_user.email,
            )
            retrained = True
            new_version = mv.version_tag
            msg += f" Model auto-retrained as {mv.version_tag} ({'promoted' if promoted else 'candidate'})."
        except Exception as exc:
            msg += f" Auto-retrain skipped: {exc}"

    return IngestResultOut(
        ticker=ticker_clean,
        rows_ingested=ingested,
        total_bars=total_bars,
        source="csv",
        retrained=retrained,
        new_model_version=new_version,
        promoted=promoted,
        message=msg,
    )


@router.post("/sync-live", response_model=IngestResultOut)
def sync_live_ticker(
    payload: LiveSyncRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    ticker_clean = payload.ticker.strip().upper()
    try:
        hist = yf.Ticker(ticker_clean).history(period=payload.period, auto_adjust=False)
        if hist is None or hist.empty:
            raise ValueError(f"Yahoo Finance returned no candles for '{ticker_clean}'.")
        hist = hist.reset_index()
        rows = _normalize_df(hist)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Live fetch failed for {ticker_clean}: {exc}. You can upload OHLCV data via CSV instead.",
        )

    sym = db.query(Symbol).filter(Symbol.ticker == ticker_clean).first()
    if not sym:
        sym = Symbol(
            ticker=ticker_clean,
            name=(payload.name or ticker_clean).strip(),
            market=payload.market.strip() or ("NSE" if ticker_clean.endswith(".NS") else "US"),
            sector=payload.sector.strip() or "Equity",
            currency="INR" if ticker_clean.endswith(".NS") else (payload.currency.strip().upper() or "USD"),
        )
        db.add(sym)
        db.commit()
        db.refresh(sym)

    ingested = _upsert_bars(db, sym, rows, source="yfinance")
    total_bars = db.query(PriceBar).filter(PriceBar.symbol_id == sym.id).count()

    msg = f"Synced {ingested} live candles for {ticker_clean} via Yahoo Finance ({total_bars} total bars)."
    db.add(
        TrainingRun(
            ticker=ticker_clean,
            action="yfinance_sync",
            rows_ingested=ingested,
            promoted=False,
            summary=msg,
        )
    )
    db.commit()

    retrained = False
    new_version = None
    promoted = False
    if payload.auto_retrain:
        try:
            mv, promoted, _ = train_and_register_model(
                db,
                trigger_reason=f"auto_sync:{ticker_clean}",
                trained_by=current_user.email,
            )
            retrained = True
            new_version = mv.version_tag
            msg += f" Model auto-retrained as {mv.version_tag} ({'promoted' if promoted else 'candidate'})."
        except Exception as exc:
            msg += f" Auto-retrain skipped: {exc}"

    return IngestResultOut(
        ticker=ticker_clean,
        rows_ingested=ingested,
        total_bars=total_bars,
        source="yfinance",
        retrained=retrained,
        new_model_version=new_version,
        promoted=promoted,
        message=msg,
    )
