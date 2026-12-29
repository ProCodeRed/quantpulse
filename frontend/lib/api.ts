import type {
  AlgorithmChoice,
  BacktestResult,
  IngestResult,
  ModelVersion,
  Overview,
  PortfolioSummary,
  SymbolSignalSummary,
  TickerAnalysis,
  TokenResponse,
  TrainingRun,
  TrainResponse,
  User,
} from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const TOKEN_KEY = "quantpulse_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });

  if (res.status === 204) return undefined as T;

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const detail =
      data && typeof data === "object" && "detail" in data
        ? String((data as { detail: unknown }).detail)
        : `Request failed (${res.status})`;
    if (res.status === 401 && typeof window !== "undefined") {
      clearStoredToken();
    }
    throw new Error(detail);
  }
  return data as T;
}

export const api = {
  // Auth
  login: (email: string, password: string) =>
    request<TokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (email: string, full_name: string, password: string) =>
    request<TokenResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, full_name, password }),
    }),
  me: () => request<User>("/api/auth/me"),

  // Overview & Signals
  getOverview: () => request<Overview>("/api/overview"),
  listSymbols: (watchlistOnly = false) =>
    request<SymbolSignalSummary[]>(`/api/symbols${watchlistOnly ? "?watchlist_only=true" : ""}`),
  analyzeTicker: (ticker: string, days = 160) =>
    request<TickerAnalysis>(`/api/symbols/${encodeURIComponent(ticker)}/analyze?days=${days}`),
  runBacktest: (
    ticker: string,
    payload: {
      initial_capital: number;
      min_confidence: number;
      lookback_days: number;
      stop_loss_pct: number;
      take_profit_pct: number;
    }
  ) =>
    request<BacktestResult>(`/api/symbols/${encodeURIComponent(ticker)}/backtest`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  toggleWatchlist: (ticker: string) =>
    request<{ ticker: string; in_watchlist: boolean }>(
      `/api/watchlist/${encodeURIComponent(ticker)}/toggle`,
      { method: "POST" }
    ),
  deleteSymbol: (ticker: string) =>
    request<void>(`/api/symbols/${encodeURIComponent(ticker)}`, { method: "DELETE" }),

  // Data Ingestion
  uploadCsv: (formData: FormData) =>
    request<IngestResult>("/api/data/upload-csv", { method: "POST", body: formData }),
  syncLive: (payload: {
    ticker: string;
    name?: string;
    market?: string;
    sector?: string;
    currency?: string;
    period?: "6mo" | "1y" | "2y";
    auto_retrain: boolean;
  }) =>
    request<IngestResult>("/api/data/sync-live", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  downloadFile: async (path: string, filename: string) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Model Registry & Training
  listModels: () => request<ModelVersion[]>("/api/models"),
  listRuns: () => request<TrainingRun[]>("/api/models/runs"),
  trainModel: (payload: {
    algorithm: AlgorithmChoice;
    horizon_days: number;
    buy_threshold_pct: number;
    sell_threshold_pct: number;
    force_promote: boolean;
  }) =>
    request<TrainResponse>("/api/models/train", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  activateModel: (modelId: number) =>
    request<ModelVersion>(`/api/models/${modelId}/activate`, { method: "POST" }),

  // Current Portfolio Holdings
  getPortfolio: (usdToInr = 84, live = false) =>
    request<PortfolioSummary>(`/api/portfolio?usd_to_inr=${usdToInr}&live=${live}`),
  addPosition: (payload: {
    ticker: string;
    shares: number;
    avg_buy_price: number;
    currency?: string;
    buy_date?: string | null;
    notes?: string;
  }) =>
    request<PortfolioSummary>("/api/portfolio", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updatePosition: (
    id: number,
    payload: {
      shares?: number;
      avg_buy_price?: number;
      currency?: string;
      buy_date?: string | null;
      notes?: string;
    }
  ) =>
    request<PortfolioSummary>(`/api/portfolio/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deletePosition: (id: number) =>
    request<void>(`/api/portfolio/${id}`, { method: "DELETE" }),
  syncPosition: (id: number) =>
    request<PortfolioSummary>(`/api/portfolio/${id}/sync`, { method: "POST" }),
  getMarketFeeds: () =>
    request<{ us_feed: string; india_feed: string }>("/api/portfolio/feeds"),
  getPortfolioStreamUrl: (usdToInr = 84, interval = 5) =>
    `${API_BASE}/api/portfolio/stream?usd_to_inr=${usdToInr}&interval=${interval}`,
};
