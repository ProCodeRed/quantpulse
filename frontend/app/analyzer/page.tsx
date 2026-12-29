"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, RefreshCw } from "lucide-react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { SignalBadge } from "@/components/SignalBadge";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/providers";
import { currencySymbol, type SymbolSignalSummary, type TickerAnalysis } from "@/lib/types";

function AnalyzerInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const initialTicker = params.get("ticker") || "NVDA";

  const [symbols, setSymbols] = useState<SymbolSignalSummary[]>([]);
  const [ticker, setTicker] = useState(initialTicker);
  const [days, setDays] = useState(140);
  const [analysis, setAnalysis] = useState<TickerAnalysis | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    api.listSymbols().then((list) => {
      setSymbols(list);
      if (list.length && !list.some((s) => s.ticker === ticker)) {
        setTicker(list[0].ticker);
      }
    }).catch(() => {});
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadAnalysis = useCallback(async () => {
    if (!ticker) return;
    setLoading(true);
    try {
      const data = await api.analyzeTicker(ticker, days);
      setAnalysis(data);
    } finally {
      setLoading(false);
    }
  }, [ticker, days]);

  useEffect(() => {
    if (user && ticker) loadAnalysis().catch(() => {});
  }, [user, ticker, days, loadAnalysis]);

  const cur = currencySymbol(analysis?.summary.currency || "USD");

  // Attach discrete buy/sell dot values so Recharts plots exact Entry / Exit markers on the price curve
  const chartData = (analysis?.series || []).map((pt) => ({
    ...pt,
    buyMarker: pt.signal === "BUY" && pt.prob_buy >= 0.42 ? pt.close : null,
    sellMarker: pt.signal === "SELL" && pt.prob_sell >= 0.42 ? pt.close : null,
  }));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Entry / Exit Analyzer</h1>
            <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
              Price trajectory with EMA 9/21, Bollinger Bands, RSI-14, and ML entry/exit markers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ticker}
              onChange={(e) => setTicker(e.target.value)}
              className="input-field px-3 py-2 text-xs font-semibold"
            >
              {symbols.map((s) => (
                <option key={s.ticker} value={s.ticker}>
                  {s.ticker} — {s.name}
                </option>
              ))}
            </select>
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="input-field px-3 py-2 text-xs"
            >
              {[60, 100, 140, 220, 320].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
            <button
              onClick={() =>
                api.downloadFile(
                  `/api/symbols/${encodeURIComponent(ticker)}/export.csv`,
                  `${ticker.toLowerCase()}-ohlcv.csv`
                )
              }
              className="btn-ghost px-3 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button onClick={loadAnalysis} className="btn-ghost p-2 cursor-pointer" title="Refresh">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {!analysis ? (
          <div className="card h-96 animate-pulse" />
        ) : (
          <>
            {/* Top Trade Plan Summary */}
            <div className="grid lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 card p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                    {analysis.summary.name} · {analysis.model_version}
                  </p>
                  <p className="text-3xl font-semibold tabular-nums mt-1">
                    {cur}
                    {analysis.summary.last_close?.toFixed(2)}
                  </p>
                  <p
                    className="text-xs mt-1 tabular-nums"
                    style={{
                      color: (analysis.summary.day_change_pct || 0) >= 0 ? "var(--buy)" : "var(--sell)",
                    }}
                  >
                    {(analysis.summary.day_change_pct || 0) >= 0 ? "+" : ""}
                    {analysis.summary.day_change_pct?.toFixed(2)}% last bar · {analysis.summary.last_date}
                  </p>
                </div>
                <SignalBadge signal={analysis.summary.signal} confidence={analysis.summary.confidence} size="lg" />
              </div>

              <div className="lg:col-span-7 grid sm:grid-cols-4 gap-3">
                {[
                  { label: "Entry Price", val: `${cur}${analysis.summary.entry_price?.toFixed(2)}`, color: "var(--text)" },
                  { label: "Stop-Loss (1.8×ATR)", val: `${cur}${analysis.summary.stop_loss?.toFixed(2)}`, color: "var(--sell)" },
                  { label: "Take-Profit (3.2×ATR)", val: `${cur}${analysis.summary.take_profit?.toFixed(2)}`, color: "var(--buy)" },
                  { label: "Risk / Reward", val: `${analysis.summary.risk_reward ?? "—"} : 1`, color: "var(--blue)" },
                ].map((box) => (
                  <div key={box.label} className="card p-4 flex flex-col justify-between">
                    <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                      {box.label}
                    </p>
                    <p className="text-lg font-semibold tabular-nums mt-2" style={{ color: box.color }}>
                      {box.val}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Main Price + Indicators + Entry/Exit Markers Chart */}
            <div className="card p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-sm">{ticker} Price &amp; ML Entry/Exit Overlay</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                    Green dots mark high-confidence BUY entries · Red dots mark SELL exits
                  </p>
                </div>
                <div className="flex flex-wrap gap-3 text-[11px]" style={{ color: "var(--muted)" }}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-slate-200" /> Close
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-sky-400" /> EMA 9
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-400" /> EMA 21
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" /> BUY
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-rose-400" /> SELL
                  </span>
                </div>
              </div>

              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tick={{ fill: "var(--muted)", fontSize: 10 }} minTickGap={28} axisLine={false} tickLine={false} />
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
                    <Line type="monotone" dataKey="bb_upper" stroke="var(--border-strong)" strokeDasharray="4 4" dot={false} strokeWidth={1} name="BB Upper" />
                    <Line type="monotone" dataKey="bb_lower" stroke="var(--border-strong)" strokeDasharray="4 4" dot={false} strokeWidth={1} name="BB Lower" />
                    <Line type="monotone" dataKey="ema_9" stroke="#38bdf8" dot={false} strokeWidth={1.5} name="EMA 9" />
                    <Line type="monotone" dataKey="ema_21" stroke="#f59e0b" dot={false} strokeWidth={1.5} name="EMA 21" />
                    <Line type="monotone" dataKey="close" stroke="#e2e8f0" dot={false} strokeWidth={2} name="Close" />
                    <Scatter dataKey="buyMarker" fill="#10b981" name="BUY Signal" />
                    <Scatter dataKey="sellMarker" fill="#f43f5e" name="SELL Signal" />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* RSI Sub-Chart + Signal Reasoning */}
            <div className="grid lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 card p-5 sm:p-6 space-y-3">
                <h3 className="font-semibold text-sm">RSI (14) Momentum Oscillator</h3>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="date" tick={{ fill: "var(--muted)", fontSize: 10 }} minTickGap={30} axisLine={false} tickLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={false} tickLine={false} />
                      <ReferenceLine y={70} stroke="var(--sell)" strokeDasharray="3 3" />
                      <ReferenceLine y={30} stroke="var(--buy)" strokeDasharray="3 3" />
                      <Tooltip
                        contentStyle={{
                          background: "var(--surface)",
                          border: "1px solid var(--border-strong)",
                          borderRadius: 10,
                          fontSize: 12,
                          color: "var(--text)",
                        }}
                      />
                      <Line type="monotone" dataKey="rsi_14" stroke="#a78bfa" dot={false} strokeWidth={2} name="RSI 14" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-5 card p-5 sm:p-6 space-y-3">
                <h3 className="font-semibold text-sm">Indicator Breakdown</h3>
                <div className="space-y-2.5">
                  {analysis.reasons.map((r) => (
                    <div key={r.indicator} className="card-subtle p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold">{r.indicator}</span>
                        <span
                          className="font-mono font-semibold px-2 py-0.5 rounded-full text-[10px]"
                          style={{
                            background:
                              r.stance === "bullish"
                                ? "var(--buy-soft)"
                                : r.stance === "bearish"
                                ? "var(--sell-soft)"
                                : "var(--hold-soft)",
                            color:
                              r.stance === "bullish"
                                ? "var(--buy)"
                                : r.stance === "bearish"
                                ? "var(--sell)"
                                : "var(--hold)",
                          }}
                        >
                          {r.value} · {r.stance}
                        </span>
                      </div>
                      <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                        {r.note}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

export default function AnalyzerPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm opacity-60">Loading analyzer...</div>}>
      <AnalyzerInner />
    </Suspense>
  );
}
