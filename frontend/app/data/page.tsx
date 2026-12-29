"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { CheckCircle2, CloudDownload, DatabaseZap, Download, Trash2, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/providers";
import type { IngestResult, SymbolSignalSummary } from "@/lib/types";

export default function DataPage() {
  const { user } = useAuth();
  const [symbols, setSymbols] = useState<SymbolSignalSummary[]>([]);
  const [feedback, setFeedback] = useState<IngestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // CSV Upload state
  const [csvTicker, setCsvTicker] = useState("INFY.NS");
  const [csvName, setCsvName] = useState("Infosys Ltd");
  const [csvMarket, setCsvMarket] = useState("NSE");
  const [csvCurrency, setCsvCurrency] = useState("INR");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvRetrain, setCsvRetrain] = useState(true);
  const [uploading, setUploading] = useState(false);

  // Live Yahoo Finance sync state
  const [syncTicker, setSyncTicker] = useState("GOOGL");
  const [syncPeriod, setSyncPeriod] = useState<"6mo" | "1y" | "2y">("1y");
  const [syncRetrain, setSyncRetrain] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const loadSymbols = useCallback(async () => {
    const list = await api.listSymbols();
    setSymbols(list);
  }, []);

  useEffect(() => {
    if (user) loadSymbols().catch(() => {});
  }, [user, loadSymbols]);

  const handleUploadCsv = async (e: FormEvent) => {
    e.preventDefault();
    if (!csvFile) {
      setError("Please select a CSV file containing Date, Open, High, Low, Close, Volume columns.");
      return;
    }
    setUploading(true);
    setError(null);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("ticker", csvTicker);
      fd.append("name", csvName);
      fd.append("market", csvMarket);
      fd.append("currency", csvCurrency);
      fd.append("auto_retrain", String(csvRetrain));
      fd.append("file", csvFile);
      const res = await api.uploadCsv(fd);
      setFeedback(res);
      setCsvFile(null);
      await loadSymbols();
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const handleSyncLive = async (e: FormEvent) => {
    e.preventDefault();
    setSyncing(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.syncLive({
        ticker: syncTicker,
        period: syncPeriod,
        auto_retrain: syncRetrain,
      });
      setFeedback(res);
      await loadSymbols();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Live fetch failed.");
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (ticker: string) => {
    await api.deleteSymbol(ticker);
    await loadSymbols();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2.5">
              <DatabaseZap className="h-6 w-6 text-sky-400" />
              Data Ingestion &amp; Auto-Retrain
            </h1>
            <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
              Feed new OHLCV data via CSV or live Yahoo Finance sync to continuously retrain the ML engine.
            </p>
          </div>
          <button
            onClick={() => api.downloadFile("/api/data/sample-csv", "quantpulse-sample-ohlcv.csv")}
            className="btn-ghost px-3.5 py-2 text-xs font-medium inline-flex items-center gap-1.5 self-start cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Sample CSV Template
          </button>
        </div>

        {feedback && (
          <div
            className="card px-4 py-3 text-xs font-medium flex items-center gap-2"
            style={{ background: "var(--buy-soft)", color: "var(--buy)", borderColor: "transparent" }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback.message}
          </div>
        )}
        {error && (
          <div
            className="card px-4 py-3 text-xs"
            style={{ background: "var(--sell-soft)", color: "var(--sell)", borderColor: "transparent" }}
          >
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-5">
          {/* Upload CSV Card */}
          <form onSubmit={handleUploadCsv} className="card p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Upload className="h-4.5 w-4.5 text-emerald-400" />
              <h2 className="font-semibold text-sm">Upload New Training Data (CSV)</h2>
            </div>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Required columns: <span className="font-mono">Date, Open, High, Low, Close, Volume</span>. Upserts existing dates and adds custom tickers automatically.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                  Ticker
                </label>
                <input required value={csvTicker} onChange={(e) => setCsvTicker(e.target.value)} className="input-field w-full px-3 py-2 text-xs font-semibold uppercase" />
              </div>
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                  Company Name
                </label>
                <input value={csvName} onChange={(e) => setCsvName(e.target.value)} className="input-field w-full px-3 py-2 text-xs" />
              </div>
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                  Market
                </label>
                <select value={csvMarket} onChange={(e) => setCsvMarket(e.target.value)} className="input-field w-full px-3 py-2 text-xs">
                  <option value="US">US</option>
                  <option value="NSE">NSE (India)</option>
                  <option value="BSE">BSE (India)</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                  Currency
                </label>
                <select value={csvCurrency} onChange={(e) => setCsvCurrency(e.target.value)} className="input-field w-full px-3 py-2 text-xs">
                  <option value="USD">USD ($)</option>
                  <option value="INR">INR (₹)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                OHLCV CSV File
              </label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="input-field w-full px-3 py-2 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-emerald-500/20 file:px-2.5 file:py-1 file:text-xs file:text-emerald-300"
              />
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={csvRetrain} onChange={(e) => setCsvRetrain(e.target.checked)} className="accent-emerald-500" />
              <span>Automatically retrain ML model after upload</span>
            </label>

            <button type="submit" disabled={uploading} className="btn-primary w-full py-2.5 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "Ingesting & Training..." : "Upload CSV & Update Model"}
            </button>
          </form>

          {/* Live Yahoo Finance Sync Card */}
          <form onSubmit={handleSyncLive} className="card p-6 space-y-4 flex flex-col">
            <div className="flex items-center gap-2">
              <CloudDownload className="h-4.5 w-4.5 text-sky-400" />
              <h2 className="font-semibold text-sm">Sync Live Market Candles (Yahoo Finance)</h2>
            </div>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Pull real historical &amp; recent daily OHLCV candles for any global ticker (e.g. <span className="font-mono">GOOGL</span>, <span className="font-mono">TSLA</span>, <span className="font-mono">INFY.NS</span>, <span className="font-mono">HDFCBANK.NS</span>).
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                  Ticker Symbol
                </label>
                <input required value={syncTicker} onChange={(e) => setSyncTicker(e.target.value)} placeholder="GOOGL" className="input-field w-full px-3 py-2 text-xs font-semibold uppercase" />
              </div>
              <div className="space-y-1">
                <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                  History Period
                </label>
                <select value={syncPeriod} onChange={(e) => setSyncPeriod(e.target.value as "6mo" | "1y" | "2y")} className="input-field w-full px-3 py-2 text-xs">
                  <option value="6mo">6 Months</option>
                  <option value="1y">1 Year</option>
                  <option value="2y">2 Years</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={syncRetrain} onChange={(e) => setSyncRetrain(e.target.checked)} className="accent-emerald-500" />
              <span>Automatically retrain ML model after sync</span>
            </label>

            <div className="flex-1" />
            <button type="submit" disabled={syncing} className="btn-primary w-full py-2.5 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer" style={{ background: "#0284c7" }}>
              <CloudDownload className="h-3.5 w-3.5" />
              {syncing ? "Fetching Live Data..." : "Fetch Live Candles"}
            </button>
          </form>
        </div>

        {/* Dataset Inventory Table */}
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 border-b" style={{ borderColor: "var(--border)" }}>
            <h2 className="font-semibold text-sm">Stored Datasets ({symbols.length} symbols)</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr style={{ background: "var(--surface-2)", color: "var(--muted)" }}>
                  <th className="py-2.5 px-4 font-medium">Ticker</th>
                  <th className="py-2.5 px-4 font-medium">Market</th>
                  <th className="py-2.5 px-4 font-medium">Candle Bars</th>
                  <th className="py-2.5 px-4 font-medium">Latest Date</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {symbols.map((s) => (
                  <tr key={s.ticker} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="py-2.5 px-4">
                      <span className="font-semibold">{s.ticker}</span>
                      <span className="ml-2" style={{ color: "var(--muted)" }}>
                        {s.name}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">{s.market}</td>
                    <td className="py-2.5 px-4 tabular-nums">{s.bars_count}</td>
                    <td className="py-2.5 px-4 font-mono">{s.last_date || "—"}</td>
                    <td className="py-2.5 px-4 text-right space-x-2">
                      <button
                        onClick={() =>
                          api.downloadFile(
                            `/api/symbols/${encodeURIComponent(s.ticker)}/export.csv`,
                            `${s.ticker.toLowerCase()}-ohlcv.csv`
                          )
                        }
                        className="btn-ghost px-2.5 py-1 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="h-3 w-3" /> Export
                      </button>
                      <button
                        onClick={() => handleDelete(s.ticker)}
                        className="p-1 rounded hover:text-rose-400 cursor-pointer inline-flex align-middle"
                        style={{ color: "var(--muted)" }}
                        title="Delete dataset"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
