from datetime import date, timedelta
import numpy as np
from sqlalchemy.orm import Session

from .auth import hash_password
from .ml_engine import get_active_model, train_and_register_model
from .models import PortfolioPosition, PriceBar, Symbol, TrainingRun, User, WatchlistItem

DEMO_EMAIL = "demo@quantpulse.ai"
DEMO_PASSWORD = "QuantPulse123!"

SEED_SYMBOLS = [
    ("AAPL", "Apple Inc.", "US", "Technology", "USD", 185.0, 0.0007, 0.015, 42),
    ("NVDA", "NVIDIA Corp.", "US", "Semiconductors", "USD", 92.0, 0.0014, 0.026, 77),
    ("MSFT", "Microsoft Corp.", "US", "Software", "USD", 375.0, 0.0006, 0.014, 19),
    ("RELIANCE.NS", "Reliance Industries", "NSE", "Energy & Telecom", "INR", 1280.0, 0.0005, 0.016, 101),
    ("TCS.NS", "Tata Consultancy Services", "NSE", "IT Services", "INR", 3650.0, 0.0004, 0.013, 205),
]


def _generate_realistic_bars(
    start_price: float,
    drift: float,
    vol: float,
    seed: int,
    num_days: int = 380,
) -> list[dict]:
    rng = np.random.default_rng(seed)
    today = date.today()
    # Generate weekday trading dates ending today
    trading_dates: list[date] = []
    cursor = today
    while len(trading_dates) < num_days:
        if cursor.weekday() < 5:
            trading_dates.append(cursor)
        cursor -= timedelta(days=1)
    trading_dates.reverse()

    price = start_price
    bars: list[dict] = []
    # Cyclical regime shifts (bull / pullback / consolidation) so indicators reflect genuine swings
    for i, d in enumerate(trading_dates):
        regime = 0.0016 * np.sin(i / 24.0) + 0.0009 * np.cos(i / 11.0)
        shock = rng.normal(drift + regime, vol)
        open_p = price * (1 + rng.normal(0, vol * 0.25))
        close_p = max(1.0, price * (1 + shock))
        intraday_spread = abs(shock) + abs(rng.normal(vol * 0.6, vol * 0.35))
        high_p = max(open_p, close_p) * (1 + intraday_spread * 0.55)
        low_p = max(0.5, min(open_p, close_p) * (1 - intraday_spread * 0.55))
        base_vol = 28_000_000 if start_price < 500 else 3_200_000
        volume = base_vol * (0.7 + min(abs(shock) / max(vol, 1e-4), 3.0) * 0.65 + rng.uniform(0, 0.6))

        bars.append(
            {
                "bar_date": d,
                "open": round(float(open_p), 2),
                "high": round(float(high_p), 2),
                "low": round(float(low_p), 2),
                "close": round(float(close_p), 2),
                "volume": round(float(volume), 0),
            }
        )
        price = close_p
    return bars


def seed_quantpulse(db: Session) -> None:
    user = db.query(User).filter(User.email == DEMO_EMAIL).first()
    if not user:
        user = User(
            email=DEMO_EMAIL,
            full_name="Maya Patel",
            hashed_password=hash_password(DEMO_PASSWORD),
        )
        db.add(user)
        db.flush()

    created_symbols: list[Symbol] = []
    for ticker, name, market, sector, currency, start_p, drift, vol, rng_seed in SEED_SYMBOLS:
        sym = db.query(Symbol).filter(Symbol.ticker == ticker).first()
        if not sym:
            sym = Symbol(
                ticker=ticker,
                name=name,
                market=market,
                sector=sector,
                currency=currency,
            )
            db.add(sym)
            db.flush()
            rows = _generate_realistic_bars(start_p, drift, vol, rng_seed)
            for r in rows:
                db.add(PriceBar(symbol_id=sym.id, source="seed", **r))
        created_symbols.append(sym)

    # Ensure demo user watches top 3 symbols
    if db.query(WatchlistItem).filter(WatchlistItem.user_id == user.id).count() == 0:
        for sym in created_symbols[:3]:
            db.add(WatchlistItem(user_id=user.id, symbol_id=sym.id, notes="Core watchlist"))

    # Seed starter current portfolio holdings for demo account
    if db.query(PortfolioPosition).filter(PortfolioPosition.user_id == user.id).count() == 0:
        starter_holdings = [
            ("NVDA", 15, 148.50, "USD", date.today() - timedelta(days=95), "AI compute core position"),
            ("AAPL", 22, 198.20, "USD", date.today() - timedelta(days=140), "Long-term compounder"),
            ("RELIANCE.NS", 40, 1295.00, "INR", date.today() - timedelta(days=75), "India large-cap anchor"),
        ]
        for ticker, shares, avg_price, curr, bdate, note in starter_holdings:
            db.add(
                PortfolioPosition(
                    user_id=user.id,
                    ticker=ticker,
                    shares=shares,
                    avg_buy_price=avg_price,
                    currency=curr,
                    buy_date=bdate,
                    notes=note,
                )
            )

    db.commit()

    # Train initial v1 champion model automatically if none exists
    if get_active_model(db) is None:
        try:
            train_and_register_model(
                db,
                algorithm="random_forest",
                horizon_days=5,
                buy_threshold_pct=2.0,
                sell_threshold_pct=-2.0,
                trigger_reason="initial_seed",
                trained_by="system",
                force_promote=True,
            )
        except Exception as exc:
            db.add(
                TrainingRun(
                    ticker="ALL",
                    action="retrain",
                    rows_ingested=0,
                    promoted=False,
                    summary=f"Initial seed model skipped: {exc}",
                )
            )
            db.commit()
