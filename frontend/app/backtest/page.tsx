"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { AlertTriangle, FlaskConical, Play } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/providers";
import type { BacktestResult, SymbolSignalSummary } from "@/lib/types";

export default function BacktestPage() {
  const { user } = useAuth();
  const [symbols, setSymbols] = useState<SymbolSignalSummary[]>([]);
  const [ticker, setTicker] = useState("NVDA");
  const [capital, setCapital] = useState(10000);
  const [minConf, setMinConf] = useState(0.45);
  const [lookback, setLookback] = useState(180);
  const [stopLoss, setStopLoss] = useState(4.0);
  const [takeProfit, setTakeProfit] = useState(8.0);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api.listSymbols().then((list) => {
      setSymbols(list);
      if (list.length && !list.some((s) => s.ticker === ticker)) {
        setTicker(list[0].ticker);
      }
    }).catch(() => {});
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const executeBacktest = useCallback(async () => {
    if (!ticker) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.runBacktest(ticker, {
        initial_capital: capital,
        min_confidence: minConf,
        lookback_days: lookback,
        stop_loss_pct: stopLoss,
        take_profit_pct: takeProfit,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Backtest failed.");
    } finally {
      setRunning(false);
    }
  }, [ticker, capital, minConf, lookback, stopLoss, takeProfit]);

  useEffect(() => {
    if (user && symbols.length > 0 && !result) {
      executeBacktest();
    }
  }, [user, symbols.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    executeBacktest();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2.5">
            <FlaskConical className="h-6 w-6 text-emerald-400" />
            Backtest Lab
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
            Simulate historical strategy equity using your active ML model vs. Buy &amp; Hold.
          </p>
        </div>

        <div
          className="px-4 py-2.5 rounded-xl text-xs flex items-center gap-2"
          style={{ background: "var(--hold-soft)", color: "var(--hold)" }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Historical simulation includes in-sample bars when lookback overlaps the 80% training split. Upload unseen future CSV bars for strict out-of-sample testing.
          </span>
        </div>

        {/* Parameters Form */}
        <form onSubmit={handleSubmit} className="card p-5 grid sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div className="space-y-1">
            <label className="text-[11px]" style={{ color: "var(--muted)" }}>
              Ticker
            </label>
            <select value={ticker} onChange={(e) => setTicker(e.target.value)} className="input-field w-full px-3 py-2 text-xs font-semibold">
              {symbols.map((s) => (
                <option key={s.ticker} value={s.ticker}>
                  {s.ticker}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px]" style={{ color: "var(--muted)" }}>
              Capital ($)
            </label>
            <input type="number" min={100} value={capital} onChange={(e) => setCapital(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
          </div>
          <div className="space-y-1">
            <label className="text-[11px]" style={{ color: "var(--muted)" }}>
              Min Conf (0.2–0.9)
            </label>
            <input type="number" step={0.05} min={0.2} max={0.95} value={minConf} onChange={(e) => setMinConf(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
          </div>
          <div className="space-y-1">
            <label className="text-[11px]" style={{ color: "var(--muted)" }}>
              Lookback (days)
            </label>
            <input type="number" min={30} max={500} value={lookback} onChange={(e) => setLookback(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
          </div>
          <div className="space-y-1">
            <label className="text-[11px]" style={{ color: "var(--muted)" }}>
              Stop-Loss (%)
            </label>
            <input type="number" step={0.5} min={0.5} max={25} value={stopLoss} onChange={(e) => setStopLoss(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
          </div>
          <div className="space-y-1">
            <label className="text-[11px]" style={{ color: "var(--muted)" }}>
              Take-Profit (%)
            </label>
            <input type="number" step={0.5} min={1} max={50} value={takeProfit} onChange={(e) => setTakeProfit(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
          </div>
          <button type="submit" disabled={running} className="btn-primary py-2 px-4 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer">
            <Play className="h-3.5 w-3.5" />
            {running ? "Running..." : "Simulate"}
          </button>
        </form>

        {error && (
          <div className="card p-4 text-xs" style={{ background: "var(--sell-soft)", color: "var(--sell)" }}>
            {error}
          </div>
        )}

        {result && (
          <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {[
                {
                  label: "ML Strategy Return",
                  val: `${result.strategy_return_pct >= 0 ? "+" : ""}${result.strategy_return_pct.toFixed(2)}%`,
                  sub: `$${result.final_strategy_equity.toLocaleString()}`,
                  color: result.strategy_return_pct >= 0 ? "var(--buy)" : "var(--sell)",
                },
                {
                  label: "Buy & Hold Return",
                  val: `${result.buy_hold_return_pct >= 0 ? "+" : ""}${result.buy_hold_return_pct.toFixed(2)}%`,
                  sub: `$${result.final_buy_hold_equity.toLocaleString()}`,
                  color: "var(--blue)",
                },
                {
                  label: "Win Rate",
                  val: `${result.win_rate_pct.toFixed(1)}%`,
                  sub: `${result.total_trades} closed trades`,
                  color: "var(--text)",
                },
                {
                  label: "Max Drawdown",
                  val: `-${result.max_drawdown_pct.toFixed(2)}%`,
                  sub: "Peak-to-trough",
                  color: "var(--sell)",
                },
                {
                  label: "Sharpe Ratio",
                  val: `${result.sharpe_ratio.toFixed(2)}`,
                  sub: `Model ${result.model_version}`,
                  color: "var(--accent-hover)",
                },
              ].map((kpi) => (
                <div key={kpi.label} className="card p-4 space-y-1">
                  <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                    {kpi.label}
                  </p>
                  <p className="text-xl font-semibold tabular-nums" style={{ color: kpi.color }}>
                    {kpi.val}
                  </p>
                  <p className="text-[11px] tabular-nums" style={{ color: "var(--muted)" }}>
                    {kpi.sub}
                  </p>
                </div>
              ))}
            </div>

            {/* Equity Curve */}
            <div className="card p-5 sm:p-6 space-y-3">
              <h2 className="font-semibold text-sm">Equity Curve — {result.ticker}</h2>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={result.equity_curve} margin={{ top: 6, right: 12, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="stratGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tick={{ fill: "var(--muted)", fontSize: 10 }} minTickGap={30} axisLine={false} tickLine={false} />
                    <YAxis domain={["auto", "auto"]} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--border-strong)",
                        borderRadius: 10,
                        fontSize: 12,
                        color: "var(--text)",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="strategy_equity" stroke="#10b981" fill="url(#stratGrad)" strokeWidth={2.5} name="ML Strategy" />
                    <Area type="monotone" dataKey="buy_hold_equity" stroke="#38bdf8" fill="none" strokeDasharray="4 4" strokeWidth={2} name="Buy & Hold" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Trade Log */}
            <div className="card overflow-hidden">
              <div className="px-5 py-3.5 border-b" style={{ borderColor: "var(--border)" }}>
                <h2 className="font-semibold text-sm">Simulated Trade Log ({result.trades.length})</h2>
              </div>
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr style={{ background: "var(--surface-2)", color: "var(--muted)" }}>
                      <th className="py-2.5 px-4 font-medium">Entry Date</th>
                      <th className="py-2.5 px-4 font-medium">Exit Date</th>
                      <th className="py-2.5 px-4 font-medium">Entry</th>
                      <th className="py-2.5 px-4 font-medium">Exit</th>
                      <th className="py-2.5 px-4 font-medium">Return</th>
                      <th className="py-2.5 px-4 font-medium">PnL</th>
                      <th className="py-2.5 px-4 font-medium">Exit Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.trades.map((t, i) => (
                      <tr key={i} className="border-t" style={{ borderColor: "var(--border)" }}>
                        <td className="py-2.5 px-4 font-mono">{t.entry_date}</td>
                        <td className="py-2.5 px-4 font-mono">{t.exit_date}</td>
                        <td className="py-2.5 px-4 tabular-nums">${t.entry_price.toFixed(2)}</td>
                        <td className="py-2.5 px-4 tabular-nums">${t.exit_price.toFixed(2)}</td>
                        <td
                          className="py-2.5 px-4 font-semibold tabular-nums"
                          style={{ color: t.return_pct >= 0 ? "var(--buy)" : "var(--sell)" }}
                        >
                          {t.return_pct >= 0 ? "+" : ""}
                          {t.return_pct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-4 tabular-nums">
                          {t.pnl_amount >= 0 ? "+" : ""}${t.pnl_amount.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4" style={{ color: "var(--muted)" }}>
                          {t.exit_reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
