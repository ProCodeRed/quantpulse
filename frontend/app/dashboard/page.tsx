"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BrainCircuit,
  DatabaseZap,
  RefreshCw,
  Star,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SignalBadge } from "@/components/SignalBadge";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/providers";
import { currencySymbol, type Overview } from "@/lib/types";

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [watchOnly, setWatchOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const ov = await api.getOverview();
      setData(ov);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) load().catch(() => {});
  }, [user, load]);

  const handleToggleWatch = async (ticker: string) => {
    const res = await api.toggleWatchlist(ticker);
    setData((prev) =>
      prev
        ? {
            ...prev,
            symbols: prev.symbols.map((s) =>
              s.ticker === ticker ? { ...s, in_watchlist: res.in_watchlist } : s
            ),
          }
        : prev
    );
  };

  const visibleSymbols = data
    ? watchOnly
      ? data.symbols.filter((s) => s.in_watchlist)
      : data.symbols
    : [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Market Signals Scanner</h1>
            <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
              Latest BUY / HOLD / SELL entry &amp; exit predictions scored by your active ML model.
            </p>
          </div>
          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <Link href="/data" className="btn-ghost px-3.5 py-2 text-xs font-medium inline-flex items-center gap-1.5">
              <DatabaseZap className="h-3.5 w-3.5" />
              Upload Data
            </Link>
            <Link href="/models" className="btn-primary px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5">
              <BrainCircuit className="h-3.5 w-3.5" />
              Retrain Model
            </Link>
          </div>
        </div>

        {!data ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="card h-28 animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* KPI Strip */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="card p-5 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Active Model
                </p>
                <p className="text-lg font-semibold font-mono truncate">
                  {data.active_model?.version_tag || "None"}
                </p>
                <p className="text-xs" style={{ color: "var(--accent-hover)" }}>
                  {data.active_model?.algorithm.replace("_", " ")} · F1{" "}
                  {data.active_model ? `${(data.active_model.f1_macro * 100).toFixed(1)}%` : "—"}
                </p>
              </div>
              <div className="card p-5 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Signal Split
                </p>
                <div className="flex items-baseline gap-3 tabular-nums mt-1">
                  <span className="text-xl font-semibold" style={{ color: "var(--buy)" }}>
                    {data.buy_count} Buy
                  </span>
                  <span className="text-sm font-medium" style={{ color: "var(--hold)" }}>
                    {data.hold_count} Hold
                  </span>
                  <span className="text-sm font-medium" style={{ color: "var(--sell)" }}>
                    {data.sell_count} Sell
                  </span>
                </div>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Across {data.total_symbols} tracked tickers
                </p>
              </div>
              <div className="card p-5 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Holdout Accuracy
                </p>
                <p className="text-2xl font-semibold tabular-nums">
                  {data.active_model ? `${(data.active_model.accuracy * 100).toFixed(1)}%` : "—"}
                </p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Chronological 20% test split
                </p>
              </div>
              <div className="card p-5 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Training Corpus
                </p>
                <p className="text-2xl font-semibold tabular-nums">
                  {data.total_bars.toLocaleString()}
                </p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  OHLCV candle bars in DB
                </p>
              </div>
            </div>

            {/* Signals Table */}
            <div className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold text-sm">Tracked Tickers</h2>
                  <button
                    onClick={() => setWatchOnly((w) => !w)}
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer"
                    style={{
                      background: watchOnly ? "var(--accent-soft)" : "var(--surface-2)",
                      color: watchOnly ? "var(--accent-hover)" : "var(--muted)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {watchOnly ? "Watchlist Only" : "All Symbols"}
                  </button>
                </div>
                <button
                  onClick={load}
                  disabled={loading}
                  className="btn-ghost px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr style={{ background: "var(--surface-2)", color: "var(--muted)" }}>
                      <th className="py-3 px-4 font-medium">Ticker</th>
                      <th className="py-3 px-4 font-medium">Price</th>
                      <th className="py-3 px-4 font-medium">Signal</th>
                      <th className="py-3 px-4 font-medium">Prob (B / H / S)</th>
                      <th className="py-3 px-4 font-medium">Entry / SL / TP</th>
                      <th className="py-3 px-4 font-medium">RSI</th>
                      <th className="py-3 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleSymbols.map((s) => {
                      const cur = currencySymbol(s.currency);
                      const up = (s.day_change_pct || 0) >= 0;
                      return (
                        <tr
                          key={s.ticker}
                          className="border-t hover:bg-emerald-500/[0.03] transition-colors"
                          style={{ borderColor: "var(--border)" }}
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <button
                                onClick={() => handleToggleWatch(s.ticker)}
                                className="cursor-pointer"
                                title="Toggle watchlist"
                              >
                                <Star
                                  className="h-3.5 w-3.5"
                                  fill={s.in_watchlist ? "#f59e0b" : "none"}
                                  color={s.in_watchlist ? "#f59e0b" : "var(--muted)"}
                                />
                              </button>
                              <div>
                                <p className="font-semibold text-sm">{s.ticker}</p>
                                <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                                  {s.name} · {s.market}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 tabular-nums">
                            <p className="font-semibold">{s.last_close != null ? `${cur}${s.last_close.toFixed(2)}` : "—"}</p>
                            {s.day_change_pct != null && (
                              <p
                                className="text-[11px] inline-flex items-center gap-0.5"
                                style={{ color: up ? "var(--buy)" : "var(--sell)" }}
                              >
                                {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                                {up ? "+" : ""}
                                {s.day_change_pct.toFixed(2)}%
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <SignalBadge signal={s.signal} confidence={s.confidence} size="sm" />
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-1 w-28 h-2 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
                              <div style={{ width: `${s.prob_buy * 100}%`, background: "var(--buy)" }} className="h-full" />
                              <div style={{ width: `${s.prob_hold * 100}%`, background: "var(--hold)" }} className="h-full" />
                              <div style={{ width: `${s.prob_sell * 100}%`, background: "var(--sell)" }} className="h-full" />
                            </div>
                            <p className="text-[10px] tabular-nums mt-1" style={{ color: "var(--muted)" }}>
                              {Math.round(s.prob_buy * 100)}% / {Math.round(s.prob_hold * 100)}% / {Math.round(s.prob_sell * 100)}%
                            </p>
                          </td>
                          <td className="py-3.5 px-4 tabular-nums">
                            <span className="font-medium">{cur}{s.entry_price?.toFixed(2) ?? "—"}</span>
                            <span className="mx-1" style={{ color: "var(--muted)" }}>/</span>
                            <span style={{ color: "var(--sell)" }}>{cur}{s.stop_loss?.toFixed(2) ?? "—"}</span>
                            <span className="mx-1" style={{ color: "var(--muted)" }}>/</span>
                            <span style={{ color: "var(--buy)" }}>{cur}{s.take_profit?.toFixed(2) ?? "—"}</span>
                            {s.risk_reward && (
                              <p className="text-[10px]" style={{ color: "var(--muted)" }}>
                                R:R {s.risk_reward}:1
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4 tabular-nums font-medium">
                            {s.rsi_14 ?? "—"}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <Link
                              href={`/analyzer?ticker=${encodeURIComponent(s.ticker)}`}
                              className="inline-flex items-center gap-1 font-medium hover:underline"
                              style={{ color: "var(--accent-hover)" }}
                            >
                              Analyze <ArrowRight className="h-3 w-3" />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Training & Ingestion Activity */}
            <div className="card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-sm">Recent Self-Training &amp; Ingestion Runs</h2>
                <Link href="/models" className="text-xs font-medium hover:underline" style={{ color: "var(--accent-hover)" }}>
                  View registry
                </Link>
              </div>
              <div className="space-y-2">
                {data.recent_runs.length === 0 ? (
                  <p className="text-xs py-4" style={{ color: "var(--muted)" }}>
                    No runs yet.
                  </p>
                ) : (
                  data.recent_runs.map((r) => (
                    <div key={r.id} className="card-subtle px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold font-mono mr-2">{r.ticker}</span>
                        <span style={{ color: "var(--text-secondary)" }}>{r.summary}</span>
                      </div>
                      <span
                        className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full shrink-0"
                        style={{
                          background: r.promoted ? "var(--buy-soft)" : "var(--blue-soft)",
                          color: r.promoted ? "var(--buy)" : "var(--blue)",
                        }}
                      >
                        {r.action}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
