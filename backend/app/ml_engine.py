import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import (
    ExtraTreesClassifier,
    GradientBoostingClassifier,
    RandomForestClassifier,
)
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sqlalchemy.orm import Session

from .config import settings
from .models import ModelVersion, PriceBar, Symbol, TrainingRun
from .schemas import (
    BacktestOut,
    BacktestRequest,
    BacktestTrade,
    CandleSignalPoint,
    EquityPoint,
    FeatureImportanceItem,
    ModelVersionOut,
    SignalReason,
    SymbolSignalSummary,
)

# Ordered class mapping: 0=SELL, 1=HOLD, 2=BUY
CLASS_LABELS = {0: "SELL", 1: "HOLD", 2: "BUY"}

FEATURE_COLS = [
    "ret_1d",
    "ret_3d",
    "ret_5d",
    "ret_10d",
    "ema_9_21_spread",
    "ema_21_50_spread",
    "price_vs_ema21",
    "rsi_14",
    "rsi_delta",
    "macd_norm",
    "macd_hist_norm",
    "bb_position",
    "bb_width",
    "atr_pct",
    "vol_zscore",
    "hl_range_pct",
]


def bars_to_dataframe(bars: list[PriceBar]) -> pd.DataFrame:
    if not bars:
        return pd.DataFrame()
    df = pd.DataFrame(
        [
            {
                "date": b.bar_date.isoformat(),
                "open": float(b.open),
                "high": float(b.high),
                "low": float(b.low),
                "close": float(b.close),
                "volume": float(b.volume),
            }
            for b in bars
        ]
    )
    df = df.sort_values("date").reset_index(drop=True)
    return df


def compute_indicators(df: pd.DataFrame) -> pd.DataFrame:
    out = df.copy()
    close = out["close"]
    high = out["high"]
    low = out["low"]
    vol = out["volume"].replace(0, np.nan).ffill().fillna(1.0)

    # EMAs
    out["ema_9"] = close.ewm(span=9, adjust=False).mean()
    out["ema_21"] = close.ewm(span=21, adjust=False).mean()
    out["ema_50"] = close.ewm(span=50, adjust=False).mean()

    # Returns
    out["ret_1d"] = close.pct_change(1)
    out["ret_3d"] = close.pct_change(3)
    out["ret_5d"] = close.pct_change(5)
    out["ret_10d"] = close.pct_change(10)

    # EMA spreads
    out["ema_9_21_spread"] = (out["ema_9"] - out["ema_21"]) / close
    out["ema_21_50_spread"] = (out["ema_21"] - out["ema_50"]) / close
    out["price_vs_ema21"] = (close - out["ema_21"]) / close

    # RSI 14 (Wilder smoothing)
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0, np.nan)
    out["rsi_14"] = (100 - (100 / (1 + rs))).fillna(50.0)
    out["rsi_delta"] = out["rsi_14"].diff(3).fillna(0.0)

    # MACD (12, 26, 9)
    ema12 = close.ewm(span=12, adjust=False).mean()
    ema26 = close.ewm(span=26, adjust=False).mean()
    out["macd"] = ema12 - ema26
    out["macd_signal"] = out["macd"].ewm(span=9, adjust=False).mean()
    out["macd_hist"] = out["macd"] - out["macd_signal"]
    out["macd_norm"] = out["macd"] / close
    out["macd_hist_norm"] = out["macd_hist"] / close

    # Bollinger Bands (20, 2)
    sma20 = close.rolling(20, min_periods=5).mean()
    std20 = close.rolling(20, min_periods=5).std().fillna(0.0)
    out["bb_upper"] = sma20 + 2 * std20
    out["bb_lower"] = sma20 - 2 * std20
    band_range = (out["bb_upper"] - out["bb_lower"]).replace(0, np.nan)
    out["bb_position"] = ((close - out["bb_lower"]) / band_range).fillna(0.5).clip(-0.5, 1.5)
    out["bb_width"] = (band_range / sma20.replace(0, np.nan)).fillna(0.0)

    # ATR 14
    prev_close = close.shift(1).fillna(close)
    tr = pd.concat(
        [
            (high - low).abs(),
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    out["atr_14"] = tr.ewm(alpha=1 / 14, min_periods=5, adjust=False).mean()
    out["atr_pct"] = (out["atr_14"] / close).fillna(0.0)

    # Volume z-score
    vol_mean = vol.rolling(20, min_periods=5).mean()
    vol_std = vol.rolling(20, min_periods=5).std().replace(0, np.nan)
    out["vol_zscore"] = ((vol - vol_mean) / vol_std).fillna(0.0).clip(-4, 4)

    # Intraday range
    out["hl_range_pct"] = ((high - low) / close).fillna(0.0)

    return out


def build_training_dataset(
    db: Session,
    horizon_days: int = 5,
    buy_threshold_pct: float = 2.0,
    sell_threshold_pct: float = -2.0,
    tickers: Optional[list[str]] = None,
) -> tuple[pd.DataFrame, pd.Series, list[str]]:
    q = db.query(Symbol)
    if tickers:
        upper = [t.strip().upper() for t in tickers if t.strip()]
        q = q.filter(Symbol.ticker.in_(upper))
    symbols = q.order_by(Symbol.ticker.asc()).all()

    frames: list[pd.DataFrame] = []
    used_tickers: list[str] = []

    buy_thr = buy_threshold_pct / 100.0
    sell_thr = sell_threshold_pct / 100.0

    for sym in symbols:
        bars = (
            db.query(PriceBar)
            .filter(PriceBar.symbol_id == sym.id)
            .order_by(PriceBar.bar_date.asc())
            .all()
        )
        if len(bars) < max(60, horizon_days + 35):
            continue
        df = compute_indicators(bars_to_dataframe(bars))
        future_ret = (df["close"].shift(-horizon_days) - df["close"]) / df["close"]
        df["target"] = np.where(future_ret >= buy_thr, 2, np.where(future_ret <= sell_thr, 0, 1))
        df["date_sort"] = df["date"]
        df = df.iloc[25:-horizon_days].copy()
        df = df.replace([np.inf, -np.inf], np.nan).dropna(subset=FEATURE_COLS + ["target"])
        if not df.empty:
            frames.append(df)
            used_tickers.append(sym.ticker)

    if not frames:
        raise ValueError("Not enough historical OHLCV bars to train (need at least 60 bars per symbol).")

    full = pd.concat(frames, ignore_index=True)
    # Chronological ordering across all symbols to prevent look-ahead leakage
    full = full.sort_values("date_sort").reset_index(drop=True)

    return full[FEATURE_COLS], full["target"].astype(int), used_tickers


def _build_estimator(algorithm: str):
    if algorithm == "gradient_boosting":
        return GradientBoostingClassifier(
            n_estimators=160,
            learning_rate=0.05,
            max_depth=3,
            subsample=0.85,
            random_state=42,
        )
    if algorithm == "extra_trees":
        return ExtraTreesClassifier(
            n_estimators=220,
            max_depth=10,
            min_samples_leaf=4,
            class_weight="balanced_subsample",
            random_state=42,
            n_jobs=-1,
        )
    return RandomForestClassifier(
        n_estimators=220,
        max_depth=9,
        min_samples_leaf=5,
        class_weight="balanced_subsample",
        random_state=42,
        n_jobs=-1,
    )


def serialize_model_version(mv: ModelVersion) -> ModelVersionOut:
    try:
        symbols = json.loads(mv.symbols_used)
    except (TypeError, ValueError):
        symbols = []
    try:
        cm = json.loads(mv.confusion_matrix_json)
    except (TypeError, ValueError):
        cm = []
    try:
        fi_raw = json.loads(mv.feature_importance_json)
        fi = [FeatureImportanceItem(**item) for item in fi_raw]
    except (TypeError, ValueError):
        fi = []

    return ModelVersionOut(
        id=mv.id,
        version_tag=mv.version_tag,
        algorithm=mv.algorithm,
        is_active=mv.is_active,
        status=mv.status,
        trigger_reason=mv.trigger_reason,
        horizon_days=mv.horizon_days,
        buy_threshold_pct=mv.buy_threshold_pct,
        sell_threshold_pct=mv.sell_threshold_pct,
        symbols_used=symbols,
        train_samples=mv.train_samples,
        test_samples=mv.test_samples,
        accuracy=round(mv.accuracy, 4),
        precision_macro=round(mv.precision_macro, 4),
        recall_macro=round(mv.recall_macro, 4),
        f1_macro=round(mv.f1_macro, 4),
        confusion_matrix=cm,
        feature_importance=fi,
        trained_by=mv.trained_by,
        created_at=mv.created_at,
    )


def train_and_register_model(
    db: Session,
    *,
    algorithm: str = "random_forest",
    horizon_days: int = 5,
    buy_threshold_pct: float = 2.0,
    sell_threshold_pct: float = -2.0,
    tickers: Optional[list[str]] = None,
    trigger_reason: str = "manual",
    trained_by: str = "system",
    force_promote: bool = False,
) -> tuple[ModelVersion, bool, Optional[float]]:
    X, y, used_tickers = build_training_dataset(
        db,
        horizon_days=horizon_days,
        buy_threshold_pct=buy_threshold_pct,
        sell_threshold_pct=sell_threshold_pct,
        tickers=tickers,
    )

    # Strict chronological 80/20 split (no random shuffling on time-series!)
    split_idx = int(len(X) * 0.8)
    if split_idx < 30 or len(X) - split_idx < 10:
        raise ValueError("Dataset split too small for reliable evaluation.")

    X_train, X_test = X.iloc[:split_idx], X.iloc[split_idx:]
    y_train, y_test = y.iloc[:split_idx], y.iloc[split_idx:]

    clf = _build_estimator(algorithm)
    clf.fit(X_train, y_train)
    preds = clf.predict(X_test)

    acc = float(accuracy_score(y_test, preds))
    prec = float(precision_score(y_test, preds, average="macro", zero_division=0))
    rec = float(recall_score(y_test, preds, average="macro", zero_division=0))
    f1 = float(f1_score(y_test, preds, average="macro", zero_division=0))
    cm = confusion_matrix(y_test, preds, labels=[0, 1, 2]).tolist()

    importances = []
    if hasattr(clf, "feature_importances_"):
        pairs = sorted(
            zip(FEATURE_COLS, clf.feature_importances_),
            key=lambda kv: kv[1],
            reverse=True,
        )
        importances = [{"feature": f, "importance": round(float(val), 4)} for f, val in pairs[:12]]

    # Persist joblib artifact
    count = db.query(ModelVersion).count()
    version_tag = f"v{count + 1}.{datetime.now(timezone.utc).strftime('%m%d%H%M%S')}"
    artifact_dir = Path(settings.MODEL_ARTIFACTS_DIR)
    artifact_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = str(artifact_dir / f"{version_tag}.joblib")
    joblib.dump(
        {
            "model": clf,
            "feature_cols": FEATURE_COLS,
            "algorithm": algorithm,
            "horizon_days": horizon_days,
            "classes": [int(c) for c in clf.classes_],
        },
        artifact_path,
    )

    # Champion vs. Challenger promotion
    current_active = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).first()
    previous_f1 = current_active.f1_macro if current_active else None
    should_promote = (
        current_active is None
        or force_promote
        or f1 >= (current_active.f1_macro - 0.005)
    )

    if should_promote:
        if current_active:
            current_active.is_active = False
            current_active.status = "archived"
        status_label = "active"
    else:
        status_label = "candidate"

    mv = ModelVersion(
        version_tag=version_tag,
        algorithm=algorithm,
        artifact_path=artifact_path,
        is_active=should_promote,
        status=status_label,
        trigger_reason=trigger_reason,
        horizon_days=horizon_days,
        buy_threshold_pct=buy_threshold_pct,
        sell_threshold_pct=sell_threshold_pct,
        symbols_used=json.dumps(used_tickers),
        train_samples=len(X_train),
        test_samples=len(X_test),
        accuracy=acc,
        precision_macro=prec,
        recall_macro=rec,
        f1_macro=f1,
        confusion_matrix_json=json.dumps(cm),
        feature_importance_json=json.dumps(importances),
        trained_by=trained_by,
    )
    db.add(mv)
    db.add(
        TrainingRun(
            ticker="ALL" if not tickers else ",".join(tickers)[:24],
            action="auto_retrain" if "auto" in trigger_reason else "retrain",
            rows_ingested=len(X),
            model_version_tag=version_tag,
            f1_macro=f1,
            promoted=should_promote,
            summary=(
                f"{algorithm} trained on {len(X_train)} rows (test {len(X_test)}), "
                f"F1={f1:.3f}, Acc={acc:.3f}. "
                + ("Promoted to active." if should_promote else "Saved as challenger candidate.")
            ),
        )
    )
    db.commit()
    db.refresh(mv)
    return mv, should_promote, previous_f1


def get_active_model(db: Session) -> Optional[ModelVersion]:
    return (
        db.query(ModelVersion)
        .filter(ModelVersion.is_active.is_(True))
        .order_by(ModelVersion.created_at.desc())
        .first()
    )


def _predict_probabilities(df_ind: pd.DataFrame, mv: ModelVersion) -> tuple[np.ndarray, np.ndarray]:
    artifact = joblib.load(mv.artifact_path)
    clf = artifact["model"]
    classes = list(artifact.get("classes", [0, 1, 2]))
    feat_df = df_ind[FEATURE_COLS].replace([np.inf, -np.inf], np.nan).fillna(0.0)
    raw_proba = clf.predict_proba(feat_df)

    # Align to [SELL(0), HOLD(1), BUY(2)]
    aligned = np.zeros((len(feat_df), 3), dtype=float)
    for col_idx, cls in enumerate(classes):
        if cls in (0, 1, 2):
            aligned[:, cls] = raw_proba[:, col_idx]
    pred_idx = aligned.argmax(axis=1)
    return pred_idx, aligned


def _build_reasons(latest: pd.Series) -> list[SignalReason]:
    reasons: list[SignalReason] = []
    rsi = float(latest.get("rsi_14", 50.0))
    if rsi < 35:
        reasons.append(SignalReason(indicator="RSI (14)", value=f"{rsi:.1f}", stance="bullish", note="Approaching oversold zone — favorable bounce/entry setup."))
    elif rsi > 68:
        reasons.append(SignalReason(indicator="RSI (14)", value=f"{rsi:.1f}", stance="bearish", note="Elevated momentum — potential exhaustion / exit zone."))
    else:
        reasons.append(SignalReason(indicator="RSI (14)", value=f"{rsi:.1f}", stance="neutral", note="Balanced momentum with room to move in either direction."))

    macd_hist = float(latest.get("macd_hist", 0.0))
    if macd_hist > 0:
        reasons.append(SignalReason(indicator="MACD Hist", value=f"{macd_hist:+.3f}", stance="bullish", note="MACD line is above signal line — upward trend bias."))
    elif macd_hist < 0:
        reasons.append(SignalReason(indicator="MACD Hist", value=f"{macd_hist:+.3f}", stance="bearish", note="MACD line is below signal line — waning momentum."))
    else:
        reasons.append(SignalReason(indicator="MACD Hist", value="0.000", stance="neutral", note="MACD lines converging near crossover."))

    spread = float(latest.get("ema_9_21_spread", 0.0)) * 100
    if spread > 0.3:
        reasons.append(SignalReason(indicator="EMA 9/21", value=f"{spread:+.2f}%", stance="bullish", note="Fast EMA leads slow EMA — short-term uptrend intact."))
    elif spread < -0.3:
        reasons.append(SignalReason(indicator="EMA 9/21", value=f"{spread:+.2f}%", stance="bearish", note="Fast EMA trails slow EMA — cautious / defensive stance."))
    else:
        reasons.append(SignalReason(indicator="EMA 9/21", value=f"{spread:+.2f}%", stance="neutral", note="Moving averages tightly compressed (consolidation)."))

    bb_pos = float(latest.get("bb_position", 0.5))
    if bb_pos < 0.2:
        reasons.append(SignalReason(indicator="Bollinger Pos", value=f"{bb_pos:.2f}", stance="bullish", note="Price hugging lower band — mean-reversion entry zone."))
    elif bb_pos > 0.85:
        reasons.append(SignalReason(indicator="Bollinger Pos", value=f"{bb_pos:.2f}", stance="bearish", note="Price testing upper band — trim or trail stop."))
    else:
        reasons.append(SignalReason(indicator="Bollinger Pos", value=f"{bb_pos:.2f}", stance="neutral", note="Trading comfortably inside the 20-day band."))

    vol_z = float(latest.get("vol_zscore", 0.0))
    if vol_z > 1.2:
        reasons.append(SignalReason(indicator="Volume Z", value=f"{vol_z:+.2f}σ", stance="bullish", note="Elevated volume confirms strong conviction behind the move."))
    else:
        reasons.append(SignalReason(indicator="Volume Z", value=f"{vol_z:+.2f}σ", stance="neutral", note="Volume near 20-day baseline."))
    return reasons


def _safe_float(val, digits: int = 2) -> Optional[float]:
    if val is None or pd.isna(val) or not np.isfinite(float(val)):
        return None
    return round(float(val), digits)


def analyze_symbol(
    db: Session,
    symbol: Symbol,
    mv: Optional[ModelVersion],
    in_watchlist: bool = False,
    series_limit: int = 180,
) -> tuple[SymbolSignalSummary, list[SignalReason], list[CandleSignalPoint]]:
    bars = (
        db.query(PriceBar)
        .filter(PriceBar.symbol_id == symbol.id)
        .order_by(PriceBar.bar_date.asc())
        .all()
    )
    if not bars or mv is None or not Path(mv.artifact_path).exists():
        summary = SymbolSignalSummary(
            ticker=symbol.ticker,
            name=symbol.name,
            market=symbol.market,
            sector=symbol.sector,
            currency=symbol.currency,
            bars_count=len(bars),
            signal="HOLD",
            confidence=0.33,
            prob_buy=0.33,
            prob_hold=0.34,
            prob_sell=0.33,
            in_watchlist=in_watchlist,
        )
        return summary, [], []

    df = compute_indicators(bars_to_dataframe(bars))
    pred_idx, proba = _predict_probabilities(df, mv)

    latest = df.iloc[-1]
    prev_close = float(df.iloc[-2]["close"]) if len(df) >= 2 else float(latest["close"])
    last_close = float(latest["close"])
    day_chg = ((last_close - prev_close) / max(prev_close, 1e-9)) * 100

    p_sell, p_hold, p_buy = float(proba[-1, 0]), float(proba[-1, 1]), float(proba[-1, 2])
    sig_label = CLASS_LABELS[int(pred_idx[-1])]
    conf = max(p_sell, p_hold, p_buy)

    atr = float(latest["atr_14"]) if pd.notna(latest["atr_14"]) else last_close * 0.02
    entry_price = round(last_close, 2)
    stop_loss = round(max(0.01, last_close - 1.8 * atr), 2)
    take_profit = round(last_close + 3.2 * atr, 2)
    risk = max(entry_price - stop_loss, 0.01)
    reward = max(take_profit - entry_price, 0.0)
    rr = round(reward / risk, 2)

    summary = SymbolSignalSummary(
        ticker=symbol.ticker,
        name=symbol.name,
        market=symbol.market,
        sector=symbol.sector,
        currency=symbol.currency,
        bars_count=len(bars),
        last_date=str(latest["date"]),
        last_close=round(last_close, 2),
        day_change_pct=round(day_chg, 2),
        signal=sig_label,
        confidence=round(conf, 4),
        prob_buy=round(p_buy, 4),
        prob_hold=round(p_hold, 4),
        prob_sell=round(p_sell, 4),
        entry_price=entry_price,
        stop_loss=stop_loss,
        take_profit=take_profit,
        rsi_14=_safe_float(latest["rsi_14"], 1),
        macd_hist=_safe_float(latest["macd_hist"], 3),
        risk_reward=rr,
        in_watchlist=in_watchlist,
    )

    reasons = _build_reasons(latest)

    tail_start = max(0, len(df) - series_limit)
    series: list[CandleSignalPoint] = []
    for i in range(tail_start, len(df)):
        row = df.iloc[i]
        series.append(
            CandleSignalPoint(
                date=str(row["date"]),
                open=round(float(row["open"]), 2),
                high=round(float(row["high"]), 2),
                low=round(float(row["low"]), 2),
                close=round(float(row["close"]), 2),
                volume=round(float(row["volume"]), 0),
                ema_9=_safe_float(row["ema_9"], 2),
                ema_21=_safe_float(row["ema_21"], 2),
                ema_50=_safe_float(row["ema_50"], 2),
                bb_upper=_safe_float(row["bb_upper"], 2),
                bb_lower=_safe_float(row["bb_lower"], 2),
                rsi_14=_safe_float(row["rsi_14"], 1),
                macd=_safe_float(row["macd"], 3),
                macd_signal=_safe_float(row["macd_signal"], 3),
                macd_hist=_safe_float(row["macd_hist"], 3),
                signal=CLASS_LABELS[int(pred_idx[i])],
                prob_buy=round(float(proba[i, 2]), 4),
                prob_hold=round(float(proba[i, 1]), 4),
                prob_sell=round(float(proba[i, 0]), 4),
            )
        )
    return summary, reasons, series


def run_backtest(
    db: Session,
    symbol: Symbol,
    mv: ModelVersion,
    params: BacktestRequest,
) -> BacktestOut:
    bars = (
        db.query(PriceBar)
        .filter(PriceBar.symbol_id == symbol.id)
        .order_by(PriceBar.bar_date.asc())
        .all()
    )
    if len(bars) < 40:
        raise ValueError("Need at least 40 bars to run a backtest.")

    df = compute_indicators(bars_to_dataframe(bars))
    pred_idx, proba = _predict_probabilities(df, mv)

    start_i = max(25, len(df) - params.lookback_days)
    cash = params.initial_capital
    shares = 0.0
    entry_price = 0.0
    entry_date = ""
    first_close = float(df.iloc[start_i]["close"])

    trades: list[BacktestTrade] = []
    equity_curve: list[EquityPoint] = []
    peak_equity = cash
    max_dd = 0.0
    daily_returns: list[float] = []
    prev_equity = cash

    for i in range(start_i, len(df)):
        row = df.iloc[i]
        price = float(row["close"])
        d_str = str(row["date"])
        sig = CLASS_LABELS[int(pred_idx[i])]
        p_buy = float(proba[i, 2])
        p_sell = float(proba[i, 0])

        if shares == 0.0 and sig == "BUY" and p_buy >= params.min_confidence:
            shares = cash / price
            entry_price = price
            entry_date = d_str
            cash = 0.0
        elif shares > 0.0:
            chg_pct = ((price - entry_price) / entry_price) * 100
            reason: Optional[str] = None
            if chg_pct <= -params.stop_loss_pct:
                reason = "Stop-Loss"
            elif chg_pct >= params.take_profit_pct:
                reason = "Take-Profit"
            elif sig == "SELL" and p_sell >= params.min_confidence:
                reason = "SELL Signal"
            elif i == len(df) - 1:
                reason = "End of Window"

            if reason:
                proceeds = shares * price
                cost_basis = shares * entry_price
                trades.append(
                    BacktestTrade(
                        entry_date=entry_date,
                        exit_date=d_str,
                        entry_price=round(entry_price, 2),
                        exit_price=round(price, 2),
                        return_pct=round(chg_pct, 2),
                        pnl_amount=round(proceeds - cost_basis, 2),
                        exit_reason=reason,
                    )
                )
                cash = proceeds
                shares = 0.0
                entry_price = 0.0
                entry_date = ""

        equity = cash + shares * price
        bh_equity = params.initial_capital * (price / first_close)
        peak_equity = max(peak_equity, equity)
        dd = ((peak_equity - equity) / max(peak_equity, 1e-9)) * 100
        max_dd = max(max_dd, dd)
        daily_returns.append((equity - prev_equity) / max(prev_equity, 1e-9))
        prev_equity = equity

        equity_curve.append(
            EquityPoint(
                date=d_str,
                strategy_equity=round(equity, 2),
                buy_hold_equity=round(bh_equity, 2),
                signal=sig,
            )
        )

    final_eq = equity_curve[-1].strategy_equity if equity_curve else params.initial_capital
    final_bh = equity_curve[-1].buy_hold_equity if equity_curve else params.initial_capital
    wins = sum(1 for t in trades if t.return_pct > 0)
    win_rate = (wins / len(trades) * 100) if trades else 0.0

    arr = np.array(daily_returns)
    std = float(arr.std()) if len(arr) > 1 else 0.0
    sharpe = float((arr.mean() / std) * np.sqrt(252)) if std > 1e-9 else 0.0

    return BacktestOut(
        ticker=symbol.ticker,
        model_version=mv.version_tag,
        initial_capital=round(params.initial_capital, 2),
        final_strategy_equity=round(final_eq, 2),
        final_buy_hold_equity=round(final_bh, 2),
        strategy_return_pct=round(((final_eq - params.initial_capital) / params.initial_capital) * 100, 2),
        buy_hold_return_pct=round(((final_bh - params.initial_capital) / params.initial_capital) * 100, 2),
        total_trades=len(trades),
        win_rate_pct=round(win_rate, 1),
        max_drawdown_pct=round(max_dd, 2),
        sharpe_ratio=round(sharpe, 2),
        trades=trades,
        equity_curve=equity_curve,
    )
