export type SignalLabel = "BUY" | "HOLD" | "SELL";
export type AlgorithmChoice = "random_forest" | "gradient_boosting" | "extra_trees";

export interface User {
  id: number;
  email: string;
  full_name: string;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface SymbolSignalSummary {
  ticker: string;
  name: string;
  market: string;
  sector: string;
  currency: string;
  bars_count: number;
  last_date: string | null;
  last_close: number | null;
  day_change_pct: number | null;
  signal: SignalLabel;
  confidence: number;
  prob_buy: number;
  prob_hold: number;
  prob_sell: number;
  entry_price: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  rsi_14: number | null;
  macd_hist: number | null;
  risk_reward: number | null;
  in_watchlist: boolean;
}

export interface CandleSignalPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  ema_9: number | null;
  ema_21: number | null;
  ema_50: number | null;
  bb_upper: number | null;
  bb_lower: number | null;
  rsi_14: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  signal: SignalLabel;
  prob_buy: number;
  prob_hold: number;
  prob_sell: number;
}

export interface SignalReason {
  indicator: string;
  value: string;
  stance: "bullish" | "bearish" | "neutral";
  note: string;
}

export interface TickerAnalysis {
  summary: SymbolSignalSummary;
  model_version: string;
  algorithm: string;
  reasons: SignalReason[];
  series: CandleSignalPoint[];
}

export interface BacktestTrade {
  entry_date: string;
  exit_date: string;
  entry_price: number;
  exit_price: number;
  return_pct: number;
  pnl_amount: number;
  exit_reason: string;
}

export interface EquityPoint {
  date: string;
  strategy_equity: number;
  buy_hold_equity: number;
  signal: SignalLabel;
}

export interface BacktestResult {
  ticker: string;
  model_version: string;
  initial_capital: number;
  final_strategy_equity: number;
  final_buy_hold_equity: number;
  strategy_return_pct: number;
  buy_hold_return_pct: number;
  total_trades: number;
  win_rate_pct: number;
  max_drawdown_pct: number;
  sharpe_ratio: number;
  trades: BacktestTrade[];
  equity_curve: EquityPoint[];
}

export interface FeatureImportanceItem {
  feature: string;
  importance: number;
}

export interface ModelVersion {
  id: number;
  version_tag: string;
  algorithm: string;
  is_active: boolean;
  status: string;
  trigger_reason: string;
  horizon_days: number;
  buy_threshold_pct: number;
  sell_threshold_pct: number;
  symbols_used: string[];
  train_samples: number;
  test_samples: number;
  accuracy: number;
  precision_macro: number;
  recall_macro: number;
  f1_macro: number;
  confusion_matrix: number[][];
  feature_importance: FeatureImportanceItem[];
  trained_by: string;
  created_at: string;
}

export interface TrainingRun {
  id: number;
  ticker: string;
  action: string;
  rows_ingested: number;
  model_version_tag: string | null;
  f1_macro: number | null;
  promoted: boolean;
  summary: string;
  created_at: string;
}

export interface TrainResponse {
  model: ModelVersion;
  promoted: boolean;
  previous_f1: number | null;
  message: string;
}

export interface IngestResult {
  ticker: string;
  rows_ingested: number;
  total_bars: number;
  source: string;
  retrained: boolean;
  new_model_version: string | null;
  promoted: boolean;
  message: string;
}

export interface Overview {
  active_model: ModelVersion | null;
  total_symbols: number;
  total_bars: number;
  buy_count: number;
  hold_count: number;
  sell_count: number;
  symbols: SymbolSignalSummary[];
  recent_runs: TrainingRun[];
}

export function currencySymbol(currency: string): string {
  if (currency === "INR") return "₹";
  if (currency === "EUR") return "€";
  if (currency === "GBP") return "£";
  return "$";
}

export interface PortfolioPosition {
  id: number;
  ticker: string;
  name: string;
  currency: string;
  shares: number;
  avg_buy_price: number;
  buy_date: string | null;
  notes: string;
  current_price: number;
  prev_close: number | null;
  day_change_pct: number | null;
  day_pnl: number;
  quote_source: string;
  cost_basis: number;
  market_value: number;
  market_value_usd: number;
  cost_basis_usd: number;
  unrealized_pnl: number;
  unrealized_pnl_pct: number;
  allocation_pct: number;
  signal: SignalLabel;
  confidence: number;
  stop_loss: number | null;
  take_profit: number | null;
  rsi_14: number | null;
  recommendation: string;
  alert_level: "bullish" | "neutral" | "warning";
  has_ml_data: boolean;
  created_at: string;
  updated_at: string;
}

export interface PortfolioSummary {
  base_currency: string;
  usd_to_inr_rate: number;
  total_positions: number;
  total_cost_basis_usd: number;
  total_market_value_usd: number;
  total_unrealized_pnl_usd: number;
  total_day_pnl_usd: number;
  total_return_pct: number;
  exit_alerts_count: number;
  add_signals_count: number;
  hold_count: number;
  live_quotes_enabled: boolean;
  live_quotes_count: number;
  as_of: string;
  active_model_version: string | null;
  positions: PortfolioPosition[];
}
