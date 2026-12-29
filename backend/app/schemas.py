from datetime import date, datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field

SignalLabel = Literal["BUY", "HOLD", "SELL"]
AlgorithmChoice = Literal["random_forest", "gradient_boosting", "extra_trees"]


# --- Auth ---
class UserRegister(BaseModel):
    email: EmailStr
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    full_name: str
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Symbols & Signals ---
class SymbolSignalSummary(BaseModel):
    ticker: str
    name: str
    market: str
    sector: str
    currency: str
    bars_count: int
    last_date: Optional[str] = None
    last_close: Optional[float] = None
    day_change_pct: Optional[float] = None
    signal: SignalLabel
    confidence: float
    prob_buy: float
    prob_hold: float
    prob_sell: float
    entry_price: Optional[float] = None
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    rsi_14: Optional[float] = None
    macd_hist: Optional[float] = None
    risk_reward: Optional[float] = None
    in_watchlist: bool = False


class CandleSignalPoint(BaseModel):
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: float
    ema_9: Optional[float] = None
    ema_21: Optional[float] = None
    ema_50: Optional[float] = None
    bb_upper: Optional[float] = None
    bb_lower: Optional[float] = None
    rsi_14: Optional[float] = None
    macd: Optional[float] = None
    macd_signal: Optional[float] = None
    macd_hist: Optional[float] = None
    signal: SignalLabel
    prob_buy: float
    prob_hold: float
    prob_sell: float


class SignalReason(BaseModel):
    indicator: str
    value: str
    stance: Literal["bullish", "bearish", "neutral"]
    note: str


class TickerAnalysisOut(BaseModel):
    summary: SymbolSignalSummary
    model_version: str
    algorithm: str
    reasons: list[SignalReason]
    series: list[CandleSignalPoint]


# --- Backtest ---
class BacktestTrade(BaseModel):
    entry_date: str
    exit_date: str
    entry_price: float
    exit_price: float
    return_pct: float
    pnl_amount: float
    exit_reason: str


class EquityPoint(BaseModel):
    date: str
    strategy_equity: float
    buy_hold_equity: float
    signal: SignalLabel


class BacktestRequest(BaseModel):
    initial_capital: float = Field(10000.0, ge=100, le=10000000)
    min_confidence: float = Field(0.45, ge=0.2, le=0.95)
    lookback_days: int = Field(180, ge=30, le=1000)
    stop_loss_pct: float = Field(4.0, ge=0.5, le=25.0)
    take_profit_pct: float = Field(8.0, ge=1.0, le=50.0)


class BacktestOut(BaseModel):
    ticker: str
    model_version: str
    initial_capital: float
    final_strategy_equity: float
    final_buy_hold_equity: float
    strategy_return_pct: float
    buy_hold_return_pct: float
    total_trades: int
    win_rate_pct: float
    max_drawdown_pct: float
    sharpe_ratio: float
    trades: list[BacktestTrade]
    equity_curve: list[EquityPoint]


# --- Data Ingestion ---
class LiveSyncRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=24)
    name: Optional[str] = Field(None, max_length=120)
    market: str = Field("US", max_length=40)
    sector: str = Field("Technology", max_length=80)
    currency: str = Field("USD", max_length=10)
    period: Literal["6mo", "1y", "2y"] = "1y"
    auto_retrain: bool = False


class IngestResultOut(BaseModel):
    ticker: str
    rows_ingested: int
    total_bars: int
    source: str
    retrained: bool
    new_model_version: Optional[str] = None
    promoted: bool = False
    message: str


# --- Model Registry & Training ---
class TrainRequest(BaseModel):
    algorithm: AlgorithmChoice = "random_forest"
    horizon_days: int = Field(5, ge=1, le=20)
    buy_threshold_pct: float = Field(2.0, ge=0.5, le=15.0)
    sell_threshold_pct: float = Field(-2.0, le=-0.5, ge=-15.0)
    tickers: Optional[list[str]] = None
    force_promote: bool = False


class FeatureImportanceItem(BaseModel):
    feature: str
    importance: float


class ModelVersionOut(BaseModel):
    id: int
    version_tag: str
    algorithm: str
    is_active: bool
    status: str
    trigger_reason: str
    horizon_days: int
    buy_threshold_pct: float
    sell_threshold_pct: float
    symbols_used: list[str]
    train_samples: int
    test_samples: int
    accuracy: float
    precision_macro: float
    recall_macro: float
    f1_macro: float
    confusion_matrix: list[list[int]]
    feature_importance: list[FeatureImportanceItem]
    trained_by: str
    created_at: datetime


class TrainingRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    ticker: str
    action: str
    rows_ingested: int
    model_version_tag: Optional[str] = None
    f1_macro: Optional[float] = None
    promoted: bool
    summary: str
    created_at: datetime


class TrainResponseOut(BaseModel):
    model: ModelVersionOut
    promoted: bool
    previous_f1: Optional[float] = None
    message: str


class OverviewOut(BaseModel):
    active_model: Optional[ModelVersionOut] = None
    total_symbols: int
    total_bars: int
    buy_count: int
    hold_count: int
    sell_count: int
    symbols: list[SymbolSignalSummary]
    recent_runs: list[TrainingRunOut]


# --- Portfolio Holdings ---
class PositionCreate(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=24)
    shares: float = Field(..., gt=0)
    avg_buy_price: float = Field(..., gt=0)
    currency: Optional[str] = Field(None, max_length=10)
    buy_date: Optional[date] = None
    notes: str = Field("", max_length=255)


class PositionUpdate(BaseModel):
    shares: Optional[float] = Field(None, gt=0)
    avg_buy_price: Optional[float] = Field(None, gt=0)
    currency: Optional[str] = Field(None, max_length=10)
    buy_date: Optional[date] = None
    notes: Optional[str] = Field(None, max_length=255)


class PositionOut(BaseModel):
    id: int
    ticker: str
    name: str
    currency: str
    shares: float
    avg_buy_price: float
    buy_date: Optional[date] = None
    notes: str
    current_price: float
    prev_close: Optional[float] = None
    day_change_pct: Optional[float] = None
    day_pnl: float = 0.0
    quote_source: str = "db_bar"
    cost_basis: float
    market_value: float
    market_value_usd: float
    cost_basis_usd: float
    unrealized_pnl: float
    unrealized_pnl_pct: float
    allocation_pct: float
    signal: SignalLabel
    confidence: float
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    rsi_14: Optional[float] = None
    recommendation: str
    alert_level: Literal["bullish", "neutral", "warning"]
    has_ml_data: bool
    created_at: datetime
    updated_at: datetime


class PortfolioSummaryOut(BaseModel):
    base_currency: str = "USD"
    usd_to_inr_rate: float
    total_positions: int
    total_cost_basis_usd: float
    total_market_value_usd: float
    total_unrealized_pnl_usd: float
    total_day_pnl_usd: float = 0.0
    total_return_pct: float
    exit_alerts_count: int
    add_signals_count: int
    hold_count: int
    live_quotes_enabled: bool = False
    live_quotes_count: int = 0
    as_of: datetime
    active_model_version: Optional[str] = None
    positions: list[PositionOut]
