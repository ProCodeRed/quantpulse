from datetime import date, datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    full_name = Column(String(120), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    watchlists = relationship("WatchlistItem", back_populates="user", cascade="all, delete-orphan")
    positions = relationship("PortfolioPosition", back_populates="user", cascade="all, delete-orphan")


class Symbol(Base):
    __tablename__ = "symbols"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(24), unique=True, index=True, nullable=False)
    name = Column(String(120), nullable=False)
    market = Column(String(40), default="US", nullable=False)  # US | NSE | Custom
    sector = Column(String(80), default="Technology", nullable=False)
    currency = Column(String(10), default="USD", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    bars = relationship("PriceBar", back_populates="symbol", cascade="all, delete-orphan")


class PriceBar(Base):
    __tablename__ = "price_bars"
    __table_args__ = (UniqueConstraint("symbol_id", "bar_date", name="uq_symbol_bar_date"),)

    id = Column(Integer, primary_key=True, index=True)
    symbol_id = Column(Integer, ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False, index=True)
    bar_date = Column(Date, nullable=False, index=True)
    open = Column(Float, nullable=False)
    high = Column(Float, nullable=False)
    low = Column(Float, nullable=False)
    close = Column(Float, nullable=False)
    volume = Column(Float, default=0.0, nullable=False)
    source = Column(String(30), default="seed", nullable=False)  # seed | yfinance | csv

    symbol = relationship("Symbol", back_populates="bars")


class WatchlistItem(Base):
    __tablename__ = "watchlist_items"
    __table_args__ = (UniqueConstraint("user_id", "symbol_id", name="uq_user_symbol_watch"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    symbol_id = Column(Integer, ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False, index=True)
    notes = Column(String(255), default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="watchlists")
    symbol = relationship("Symbol")


class ModelVersion(Base):
    __tablename__ = "model_versions"

    id = Column(Integer, primary_key=True, index=True)
    version_tag = Column(String(40), unique=True, index=True, nullable=False)
    algorithm = Column(String(60), nullable=False)
    artifact_path = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=False, nullable=False, index=True)
    status = Column(String(30), default="active", nullable=False)  # active | candidate | archived
    trigger_reason = Column(String(120), default="manual", nullable=False)

    # Training hyperparameters
    horizon_days = Column(Integer, default=5, nullable=False)
    buy_threshold_pct = Column(Float, default=2.0, nullable=False)
    sell_threshold_pct = Column(Float, default=-2.0, nullable=False)

    # Dataset stats
    symbols_used = Column(Text, default="[]", nullable=False)
    train_samples = Column(Integer, default=0, nullable=False)
    test_samples = Column(Integer, default=0, nullable=False)

    # Evaluation metrics
    accuracy = Column(Float, default=0.0, nullable=False)
    precision_macro = Column(Float, default=0.0, nullable=False)
    recall_macro = Column(Float, default=0.0, nullable=False)
    f1_macro = Column(Float, default=0.0, nullable=False)
    confusion_matrix_json = Column(Text, default="[]", nullable=False)
    feature_importance_json = Column(Text, default="[]", nullable=False)

    trained_by = Column(String(120), default="system", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class TrainingRun(Base):
    __tablename__ = "training_runs"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String(24), default="ALL", nullable=False)
    action = Column(String(60), nullable=False)  # csv_upload | yfinance_sync | retrain | auto_retrain
    rows_ingested = Column(Integer, default=0, nullable=False)
    model_version_tag = Column(String(40), nullable=True)
    f1_macro = Column(Float, nullable=True)
    promoted = Column(Boolean, default=False, nullable=False)
    summary = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PortfolioPosition(Base):
    __tablename__ = "portfolio_positions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    ticker = Column(String(24), index=True, nullable=False)
    shares = Column(Float, nullable=False)
    avg_buy_price = Column(Float, nullable=False)
    currency = Column(String(10), default="USD", nullable=False)
    buy_date = Column(Date, nullable=True)
    notes = Column(String(255), default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    user = relationship("User", back_populates="positions")
