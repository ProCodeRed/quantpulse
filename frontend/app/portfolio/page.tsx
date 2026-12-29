"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Download,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { AppShell } from "@/components/AppShell";
import { SignalBadge } from "@/components/SignalBadge";
import { api, getStoredToken } from "@/lib/api";
import { useAuth } from "@/lib/providers";
import {
  currencySymbol,
  type PortfolioPosition,
  type PortfolioSummary,
  type SymbolSignalSummary,
} from "@/lib/types";

const PIE_COLORS = ["#10b981", "#38bdf8", "#a78bfa", "#f59e0b", "#f43f5e", "#14b8a6", "#6366f1"];

export default function PortfolioPage() {
  const { user } = useAuth();
  const [data, setData] = useState<PortfolioSummary | null>(null);
  const [symbols, setSymbols] = useState<SymbolSignalSummary[]>([]);
  const [usdToInr, setUsdToInr] = useState(84);

  // Live quote SSE streaming
  const [pollSeconds, setPollSeconds] = useState<number>(5); // 0 = off
  const [feeds, setFeeds] = useState<{ us_feed: string; india_feed: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [flashes, setFlashes] = useState<Record<number, "up" | "down">>({});
  const prevPricesRef = useRef<Record<number, number>>({});

  // Modal state
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PortfolioPosition | null>(null);
  const [ticker, setTicker] = useState("AAPL");
  const [shares, setShares] = useState("10");
  const [avgBuyPrice, setAvgBuyPrice] = useState("200");
  const [currency, setCurrency] = useState("USD");
  const [buyDate, setBuyDate] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applySummary = useCallback((pf: PortfolioSummary) => {
    const nextFlashes: Record<number, "up" | "down"> = {};
    for (const pos of pf.positions) {
      const prev = prevPricesRef.current[pos.id];
      if (prev !== undefined && pos.current_price !== prev) {
        nextFlashes[pos.id] = pos.current_price > prev ? "up" : "down";
      }
      prevPricesRef.current[pos.id] = pos.current_price;
    }
    setData(pf);
    setLastUpdated(
      new Date(pf.as_of).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    );
    if (Object.keys(nextFlashes).length > 0) {
      setFlashes(nextFlashes);
      setTimeout(() => setFlashes({}), 1200);
    }
  }, []);

  const load = useCallback(
    async (useLive = pollSeconds > 0) => {
      setRefreshing(true);
      try {
        const [pf, syms] = await Promise.all([
          api.getPortfolio(usdToInr, useLive),
          api.listSymbols(),
        ]);
        applySummary(pf);
        setSymbols(syms);
      } finally {
        setRefreshing(false);
      }
    },
    [usdToInr, pollSeconds, applySummary]
  );

  useEffect(() => {
    if (user) {
      api.getMarketFeeds().then(setFeeds).catch(() => {});
      load(pollSeconds > 0).catch(() => {});
    }
  }, [user, usdToInr]); // eslint-disable-line react-hooks/exhaustive-deps

  // Low-latency Server-Sent Events stream with Bearer auth (auto-reconnects on drop)
  useEffect(() => {
    if (!user || pollSeconds <= 0) return;
    const token = getStoredToken();
    if (!token) return;

    const controller = new AbortController();
    let active = true;

    async function connectStream() {
      while (active && !controller.signal.aborted) {
        try {
          const res = await fetch(api.getPortfolioStreamUrl(usdToInr, pollSeconds), {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
            cache: "no-store",
          });
          if (!res.ok || !res.body) throw new Error("Stream unavailable");

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (active && !controller.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop() || "";
            for (const chunk of chunks) {
              const line = chunk.trim();
              if (line.startsWith("data:")) {
                const jsonStr = line.slice(5).trim();
                if (jsonStr) {
                  applySummary(JSON.parse(jsonStr) as PortfolioSummary);
                }
              }
            }
          }
        } catch {
          if (controller.signal.aborted) break;
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
    }

    connectStream();
    return () => {
      active = false;
      controller.abort();
    };
  }, [user, usdToInr, pollSeconds, applySummary]);

  const openAdd = () => {
    setEditing(null);
    setTicker(symbols[0]?.ticker || "AAPL");
    setShares("10");
    setAvgBuyPrice(symbols[0]?.last_close ? String(symbols[0].last_close) : "150");
    setCurrency(symbols[0]?.currency || "USD");
    setBuyDate(new Date().toISOString().slice(0, 10));
    setNotes("");
    setError(null);
    setShowModal(true);
  };

  const openEdit = (pos: PortfolioPosition) => {
    setEditing(pos);
    setTicker(pos.ticker);
    setShares(String(pos.shares));
    setAvgBuyPrice(String(pos.avg_buy_price));
    setCurrency(pos.currency);
    setBuyDate(pos.buy_date || "");
    setNotes(pos.notes);
    setError(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const sh = Number(shares);
      const avg = Number(avgBuyPrice);
      if (editing) {
        const updated = await api.updatePosition(editing.id, {
          shares: sh,
          avg_buy_price: avg,
          currency,
          buy_date: buyDate || null,
          notes,
        });
        applySummary(updated);
      } else {
        const updated = await api.addPosition({
          ticker: ticker.trim().toUpperCase(),
          shares: sh,
          avg_buy_price: avg,
          currency,
          buy_date: buyDate || null,
          notes,
        });
        applySummary(updated);
        if (pollSeconds > 0) {
          api.getPortfolio(usdToInr, true).then(applySummary).catch(() => {});
        }
      }
      setShowModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save holding.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    await api.deletePosition(id);
    await load(pollSeconds > 0);
  };

  const handleSyncPosition = async (pos: PortfolioPosition) => {
    setSyncingId(pos.id);
    setError(null);
    setBanner(null);
    try {
      const updated = await api.syncPosition(pos.id);
      applySummary(updated);
      setBanner(`Synced live market data & ML signal for ${pos.ticker}.`);
      setTimeout(() => setBanner(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not sync live data for ${pos.ticker}.`);
    } finally {
      setSyncingId(null);
    }
  };

  const pnlUp = (data?.total_unrealized_pnl_usd || 0) >= 0;
  const dayUp = (data?.total_day_pnl_usd || 0) >= 0;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2.5">
              <Briefcase className="h-6 w-6 text-emerald-400" />
              My Portfolio
            </h1>
            <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
              Live-refreshed intraday quotes, Day P&amp;L, unrealized P&amp;L, and ML hold / trim / add guidance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
            {/* Live Auto-Refresh Control */}
            <div className="flex items-center gap-1.5 text-xs card-subtle px-2.5 py-1.5">
              <Radio
                className={`h-3.5 w-3.5 ${pollSeconds > 0 ? "text-emerald-400 animate-pulse" : ""}`}
                style={{ color: pollSeconds > 0 ? "var(--buy)" : "var(--muted)" }}
              />
              <span className="font-medium" style={{ color: pollSeconds > 0 ? "var(--buy)" : "var(--muted)" }}>
                {pollSeconds > 0 ? "Live" : "Paused"}
              </span>
              <select
                value={pollSeconds}
                onChange={(e) => setPollSeconds(Number(e.target.value))}
                className="bg-transparent outline-none font-mono text-[11px] cursor-pointer"
                style={{ color: "var(--text-secondary)" }}
                title="Auto-refresh interval"
              >
                <option value={5}>5s</option>
                <option value={15}>15s</option>
                <option value={30}>30s</option>
                <option value={60}>60s</option>
                <option value={0}>Off</option>
              </select>
            </div>

            <button
              onClick={() => load(true)}
              disabled={refreshing}
              className="btn-ghost px-2.5 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer"
              title="Refresh live quotes now"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>

            <div className="flex items-center gap-1.5 text-xs card-subtle px-2.5 py-1.5">
              <span style={{ color: "var(--muted)" }}>USD/INR</span>
              <input
                type="number"
                step={0.5}
                min={10}
                max={200}
                value={usdToInr}
                onChange={(e) => setUsdToInr(Number(e.target.value) || 84)}
                className="w-12 bg-transparent text-right font-mono font-semibold outline-none tabular-nums"
              />
            </div>

            <button
              onClick={() => api.downloadFile("/api/portfolio/export.csv", "quantpulse-portfolio.csv")}
              className="btn-ghost px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              onClick={openAdd}
              className="btn-primary px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add Holding
            </button>
          </div>
        </div>

        {/* Live Status Bar */}
        {data && (
          <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: "var(--muted)" }}>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: data.live_quotes_count > 0 ? "var(--buy)" : "var(--hold)" }}
              />
              {data.live_quotes_count > 0
                ? `${data.live_quotes_count}/${data.total_positions} live quotes · SSE ${pollSeconds > 0 ? `${pollSeconds}s` : "paused"}`
                : "Showing stored daily bar closes — enable Live to stream quotes"}
            </span>
            {feeds && (
              <span className="px-2 py-0.5 rounded-full" style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}>
                US: <strong className="uppercase">{feeds.us_feed}</strong> · India: <strong className="uppercase">{feeds.india_feed}</strong>
              </span>
            )}
            {lastUpdated && <span className="font-mono">Updated {lastUpdated}</span>}
          </div>
        )}

        {banner && (
          <div className="card px-4 py-3 text-xs font-medium" style={{ background: "var(--buy-soft)", color: "var(--buy)", borderColor: "transparent" }}>
            {banner}
          </div>
        )}
        {error && !showModal && (
          <div className="card px-4 py-3 text-xs" style={{ background: "var(--sell-soft)", color: "var(--sell)", borderColor: "transparent" }}>
            {error}
          </div>
        )}

        {!data ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="card h-28 animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            {/* Summary KPIs */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="card p-4 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Portfolio Value
                </p>
                <p className="text-xl font-semibold tabular-nums">
                  ${data.total_market_value_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                  {data.total_positions} active holding{data.total_positions !== 1 ? "s" : ""}
                </p>
              </div>
              <div className="card p-4 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Cost Basis
                </p>
                <p className="text-xl font-semibold tabular-nums">
                  ${data.total_cost_basis_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                  USD eq. @ ₹{data.usd_to_inr_rate}
                </p>
              </div>
              <div className="card p-4 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Today&apos;s Day P&amp;L
                </p>
                <p
                  className="text-xl font-semibold tabular-nums flex items-center gap-1"
                  style={{ color: dayUp ? "var(--buy)" : "var(--sell)" }}
                >
                  {dayUp ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                  {dayUp ? "+" : ""}${data.total_day_pnl_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                  vs. previous close
                </p>
              </div>
              <div className="card p-4 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Unrealized P&amp;L
                </p>
                <p
                  className="text-xl font-semibold tabular-nums flex items-center gap-1"
                  style={{ color: pnlUp ? "var(--buy)" : "var(--sell)" }}
                >
                  {pnlUp ? "+" : ""}${data.total_unrealized_pnl_usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </p>
                <p className="text-[11px] tabular-nums" style={{ color: pnlUp ? "var(--buy)" : "var(--sell)" }}>
                  {pnlUp ? "+" : ""}
                  {data.total_return_pct.toFixed(2)}% overall
                </p>
              </div>
              <div className="card p-4 space-y-1">
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  ML Action Signals
                </p>
                <div className="flex items-baseline gap-2.5 mt-1 tabular-nums">
                  <span className="text-lg font-semibold" style={{ color: "var(--buy)" }}>
                    {data.add_signals_count} Add
                  </span>
                  <span className="text-xs font-medium" style={{ color: "var(--hold)" }}>
                    {data.hold_count} Hold
                  </span>
                  <span className="text-xs font-semibold" style={{ color: "var(--sell)" }}>
                    {data.exit_alerts_count} Alert
                  </span>
                </div>
                <p className="text-[11px] truncate" style={{ color: "var(--muted)" }}>
                  {data.active_model_version || "N/A"}
                </p>
              </div>
            </div>

            {data.positions.length === 0 ? (
              <div className="card p-12 text-center space-y-3">
                <Briefcase className="h-8 w-8 mx-auto text-emerald-400" />
                <p className="text-sm font-medium">No holdings in your portfolio yet</p>
                <button onClick={openAdd} className="btn-primary px-4 py-2 text-xs cursor-pointer">
                  Add your first holding
                </button>
              </div>
            ) : (
              <>
                <div className="grid lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-5 card p-5 sm:p-6 flex flex-col">
                    <h2 className="font-semibold text-sm mb-2">Portfolio Allocation</h2>
                    <div className="h-48 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={data.positions}
                            dataKey="market_value_usd"
                            nameKey="ticker"
                            innerRadius={52}
                            outerRadius={78}
                            paddingAngle={3}
                          >
                            {data.positions.map((p, idx) => (
                              <Cell key={p.id} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{
                              background: "var(--surface)",
                              border: "1px solid var(--border-strong)",
                              borderRadius: 10,
                              fontSize: 12,
                              color: "var(--text)",
                            }}
                            formatter={(val) => [`$${Number(val || 0).toFixed(2)}`, "Value (USD eq.)"]}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 mt-2">
                      {data.positions.map((p, idx) => (
                        <div key={p.id} className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: PIE_COLORS[idx % PIE_COLORS.length] }} />
                            <span className="font-medium">{p.ticker}</span>
                          </span>
                          <span className="tabular-nums" style={{ color: "var(--muted)" }}>
                            {p.allocation_pct.toFixed(1)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-7 card p-5 sm:p-6 space-y-3">
                    <h2 className="font-semibold text-sm">ML Guidance on Your Holdings</h2>
                    <div className="space-y-2.5">
                      {data.positions.map((p) => {
                        const badgeBg =
                          p.alert_level === "warning"
                            ? "var(--sell-soft)"
                            : p.alert_level === "bullish"
                            ? "var(--buy-soft)"
                            : "var(--hold-soft)";
                        const badgeColor =
                          p.alert_level === "warning"
                            ? "var(--sell)"
                            : p.alert_level === "bullish"
                            ? "var(--buy)"
                            : "var(--hold)";
                        return (
                          <div key={p.id} className="card-subtle p-3.5 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-xs">{p.ticker}</span>
                                <span className="text-[11px]" style={{ color: "var(--muted)" }}>
                                  {p.shares} shares · {p.allocation_pct.toFixed(1)}% weight
                                </span>
                              </div>
                              <p className="text-[11px] mt-1" style={{ color: "var(--muted)" }}>
                                {p.has_ml_data
                                  ? `SL ${currencySymbol(p.currency)}${p.stop_loss?.toFixed(2)} · TP ${currencySymbol(p.currency)}${p.take_profit?.toFixed(2)} · RSI ${p.rsi_14}`
                                  : "Click Sync Live in the table below to unlock ML signals."}
                              </p>
                            </div>
                            <span
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0"
                              style={{ background: badgeBg, color: badgeColor }}
                            >
                              {p.alert_level === "warning" && <AlertTriangle className="h-3 w-3" />}
                              {p.recommendation}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Holdings Table */}
                <div className="card overflow-hidden">
                  <div className="px-5 py-3.5 border-b" style={{ borderColor: "var(--border)" }}>
                    <h2 className="font-semibold text-sm">Current Positions</h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr style={{ background: "var(--surface-2)", color: "var(--muted)" }}>
                          <th className="py-3 px-4 font-medium">Ticker</th>
                          <th className="py-3 px-4 font-medium">Shares</th>
                          <th className="py-3 px-4 font-medium">Avg Buy</th>
                          <th className="py-3 px-4 font-medium">Current</th>
                          <th className="py-3 px-4 font-medium">Market Value</th>
                          <th className="py-3 px-4 font-medium">Unrealized P&amp;L</th>
                          <th className="py-3 px-4 font-medium">ML Signal</th>
                          <th className="py-3 px-4 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.positions.map((p) => {
                          const cur = currencySymbol(p.currency);
                          const up = p.unrealized_pnl >= 0;
                          const dUp = (p.day_change_pct || 0) >= 0;
                          const flash = flashes[p.id];
                          return (
                            <tr
                              key={p.id}
                              className="border-t transition-colors duration-500"
                              style={{
                                borderColor: "var(--border)",
                                background:
                                  flash === "up"
                                    ? "var(--buy-soft)"
                                    : flash === "down"
                                    ? "var(--sell-soft)"
                                    : "transparent",
                              }}
                            >
                              <td className="py-3 px-4">
                                <p className="font-semibold text-sm">{p.ticker}</p>
                                <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                                  {p.name}
                                </p>
                              </td>
                              <td className="py-3 px-4 tabular-nums font-medium">{p.shares}</td>
                              <td className="py-3 px-4 tabular-nums">
                                {cur}
                                {p.avg_buy_price.toFixed(2)}
                              </td>
                              <td className="py-3 px-4 tabular-nums">
                                <div className="flex items-center gap-1.5 font-medium">
                                  <span>
                                    {cur}
                                    {p.current_price.toFixed(2)}
                                  </span>
                                  {p.quote_source.endsWith("_live") || p.quote_source === "live_quote" ? (
                                    <span
                                      className="text-[9px] uppercase font-semibold px-1.5 py-0.5 rounded"
                                      style={{ background: "var(--buy-soft)", color: "var(--buy)" }}
                                      title={`Source: ${p.quote_source}`}
                                    >
                                      {p.quote_source === "finnhub_live"
                                        ? "Finnhub"
                                        : p.quote_source === "twelvedata_live"
                                        ? "12Data"
                                        : "Live"}
                                    </span>
                                  ) : null}
                                </div>
                                {p.day_change_pct != null && (
                                  <p
                                    className="text-[10px]"
                                    style={{ color: dUp ? "var(--buy)" : "var(--sell)" }}
                                  >
                                    {dUp ? "+" : ""}
                                    {p.day_change_pct.toFixed(2)}% today
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-4 tabular-nums font-semibold">
                                {cur}
                                {p.market_value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td
                                className="py-3 px-4 tabular-nums font-semibold"
                                style={{ color: up ? "var(--buy)" : "var(--sell)" }}
                              >
                                {up ? "+" : ""}
                                {cur}
                                {p.unrealized_pnl.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                <p className="text-[10px] font-normal">
                                  {up ? "+" : ""}
                                  {p.unrealized_pnl_pct.toFixed(2)}%
                                </p>
                              </td>
                              <td className="py-3 px-4">
                                {p.has_ml_data ? (
                                  <SignalBadge signal={p.signal} confidence={p.confidence} size="sm" />
                                ) : (
                                  <button
                                    onClick={() => handleSyncPosition(p)}
                                    disabled={syncingId === p.id}
                                    className="btn-ghost px-2.5 py-1 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                    style={{ color: "var(--blue)" }}
                                  >
                                    <RefreshCw className={`h-3 w-3 ${syncingId === p.id ? "animate-spin" : ""}`} />
                                    {syncingId === p.id ? "Syncing..." : "Sync Live"}
                                  </button>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                                {p.has_ml_data && (
                                  <Link
                                    href={`/analyzer?ticker=${encodeURIComponent(p.ticker)}`}
                                    className="inline-flex items-center gap-0.5 text-[11px] font-medium hover:underline mr-1"
                                    style={{ color: "var(--accent-hover)" }}
                                  >
                                    Chart <ArrowRight className="h-3 w-3" />
                                  </Link>
                                )}
                                <button
                                  onClick={() => openEdit(p)}
                                  className="p-1.5 rounded hover:bg-emerald-500/15 cursor-pointer"
                                  style={{ color: "var(--muted)" }}
                                  title="Edit holding"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDelete(p.id)}
                                  className="p-1.5 rounded hover:text-rose-400 cursor-pointer"
                                  style={{ color: "var(--muted)" }}
                                  title="Remove holding"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="card w-full max-w-md p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-base">{editing ? `Edit ${editing.ticker}` : "Add Current Holding"}</h2>
              <button onClick={() => setShowModal(false)} className="p-1 cursor-pointer" style={{ color: "var(--muted)" }}>
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="px-3.5 py-2.5 rounded-lg text-xs" style={{ background: "var(--sell-soft)", color: "var(--sell)" }}>
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {!editing && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                      Ticker Symbol
                    </label>
                    <input
                      required
                      list="tracked-tickers"
                      value={ticker}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setTicker(val);
                        const match = symbols.find((s) => s.ticker === val);
                        if (match) {
                          setCurrency(match.currency);
                          if (match.last_close) setAvgBuyPrice(String(match.last_close));
                        }
                      }}
                      placeholder="NVDA or INFY.NS"
                      className="input-field w-full px-3 py-2 text-sm uppercase font-semibold"
                    />
                    <datalist id="tracked-tickers">
                      {symbols.map((s) => (
                        <option key={s.ticker} value={s.ticker}>
                          {s.name}
                        </option>
                      ))}
                    </datalist>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                      Currency
                    </label>
                    <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="input-field w-full px-3 py-2 text-sm">
                      <option value="USD">USD ($)</option>
                      <option value="INR">INR (₹)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    Shares / Quantity
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    min="0.0001"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                    className="input-field w-full px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                    Avg Buy Price ({currencySymbol(currency)})
                  </label>
                  <input
                    required
                    type="number"
                    step="any"
                    min="0.01"
                    value={avgBuyPrice}
                    onChange={(e) => setAvgBuyPrice(e.target.value)}
                    className="input-field w-full px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Buy Date (optional)
                </label>
                <input
                  type="date"
                  value={buyDate}
                  onChange={(e) => setBuyDate(e.target.value)}
                  className="input-field w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Notes (optional)
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Long-term swing position"
                  className="input-field w-full px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="btn-ghost px-4 py-2 text-xs cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-primary px-4 py-2 text-xs cursor-pointer">
                  {saving ? "Saving..." : editing ? "Save Changes" : "Add Holding"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
