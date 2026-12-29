"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CandlestickChart,
  DatabaseZap,
  FlaskConical,
} from "lucide-react";
import { useAuth } from "@/lib/providers";

export default function LandingPage() {
  const router = useRouter();
  const { user, loading, login } = useAuth();
  const [demoLoading, setDemoLoading] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace("/dashboard");
  }, [loading, user, router]);

  const handleDemo = async () => {
    setDemoLoading(true);
    try {
      await login("demo@quantpulse.ai", "QuantPulse123!");
      router.push("/dashboard");
    } catch {
      router.push("/login");
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="border-b sticky top-0 z-20 backdrop-blur-md"
        style={{ background: "color-mix(in srgb, var(--bg) 82%, transparent)", borderColor: "var(--border)" }}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <span className="h-8 w-8 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center text-white">
              <Activity className="h-4 w-4" />
            </span>
            <span>QuantPulse AI</span>
          </Link>
          <div className="flex items-center gap-2.5">
            <Link href="/login" className="btn-ghost px-3.5 py-1.5 text-sm">
              Sign in
            </Link>
            <Link href="/register" className="btn-primary px-3.5 py-1.5 text-sm">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-20 sm:pt-24 sm:pb-24">
          <div className="grid lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div
                className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border"
                style={{
                  background: "var(--accent-soft)",
                  borderColor: "color-mix(in srgb, var(--accent) 30%, transparent)",
                  color: "var(--accent-hover)",
                }}
              >
                <BrainCircuit className="h-3.5 w-3.5" />
                Self-Trainable ML Platform · FastAPI + scikit-learn + Next.js
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-[3.4rem] font-semibold tracking-tight leading-[1.08]">
                Predict stock{" "}
                <span className="bg-gradient-to-r from-emerald-400 via-teal-400 to-sky-400 bg-clip-text text-transparent">
                  entry &amp; exit points
                </span>{" "}
                with models you retrain live.
              </h1>

              <p className="text-base sm:text-lg max-w-xl leading-relaxed" style={{ color: "var(--muted)" }}>
                Upload new OHLCV CSV files or sync live Yahoo Finance candles, engineer 16 technical
                features automatically, promote champion-challenger scikit-learn models, and
                simulate strategies in an interactive backtest lab.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  onClick={handleDemo}
                  disabled={demoLoading}
                  className="btn-primary px-5 py-3 text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  {demoLoading ? "Launching terminal..." : "Try Live Demo"}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <Link href="/register" className="btn-ghost px-5 py-3 text-sm">
                  Create account
                </Link>
              </div>

              <div
                className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs"
                style={{ background: "var(--hold-soft)", color: "var(--hold)" }}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Educational AI/ML research showcase — not financial or investment advice.
              </div>
            </div>

            {/* Signal Preview Card */}
            <div className="lg:col-span-5">
              <div className="card p-6 space-y-5 relative overflow-hidden">
                <div
                  className="absolute -top-20 -right-20 h-48 w-48 rounded-full blur-3xl opacity-20 pointer-events-none"
                  style={{ background: "var(--accent)" }}
                />
                <div className="flex items-center justify-between relative">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider" style={{ color: "var(--muted)" }}>
                      Model Signal · NVDA
                    </p>
                    <p className="text-3xl font-semibold tabular-nums mt-1">$200.51</p>
                  </div>
                  <span
                    className="px-3 py-1 rounded-full text-xs font-semibold tabular-nums"
                    style={{ background: "var(--buy-soft)", color: "var(--buy)" }}
                  >
                    BUY · 44%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center relative">
                  {[
                    { label: "Entry Zone", val: "$200.51", color: "var(--text)" },
                    { label: "Stop-Loss", val: "$179.33", color: "var(--sell)" },
                    { label: "Take-Profit", val: "$238.16", color: "var(--buy)" },
                  ].map((b) => (
                    <div key={b.label} className="card-subtle p-3">
                      <p className="text-[10px] uppercase tracking-wider" style={{ color: "var(--muted)" }}>
                        {b.label}
                      </p>
                      <p className="text-xs font-semibold tabular-nums mt-1" style={{ color: b.color }}>
                        {b.val}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 relative text-xs">
                  {[
                    { label: "Buy probability", pct: 44, color: "var(--buy)" },
                    { label: "Hold probability", pct: 34, color: "var(--hold)" },
                    { label: "Sell probability", pct: 22, color: "var(--sell)" },
                  ].map((row) => (
                    <div key={row.label} className="space-y-1">
                      <div className="flex justify-between">
                        <span style={{ color: "var(--muted)" }}>{row.label}</span>
                        <span className="font-medium tabular-nums">{row.pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--surface-2)" }}>
                        <div className="h-full rounded-full" style={{ width: `${row.pct}%`, background: row.color }} />
                      </div>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] pt-1 border-t" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
                  Chronological 80/20 split · ATR-calibrated risk levels · Versioned .joblib artifacts
                </p>
              </div>
            </div>
          </div>
        </section>

        <section
          className="border-t py-16"
          style={{ borderColor: "var(--border)", background: "var(--surface)" }}
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                icon: CandlestickChart,
                title: "Entry / Exit Signals",
                desc: "Interactive price chart with EMA 9/21, Bollinger Bands, RSI-14, and plotted BUY/SELL markers.",
                color: "#10b981",
              },
              {
                icon: DatabaseZap,
                title: "CSV & Live Data Sync",
                desc: "Upload custom OHLCV CSVs or pull fresh Yahoo Finance candles and trigger automatic retraining.",
                color: "#38bdf8",
              },
              {
                icon: BrainCircuit,
                title: "Champion / Challenger",
                desc: "Compare Random Forest, Gradient Boosting & Extra Trees with confusion matrices and rollback.",
                color: "#a78bfa",
              },
              {
                icon: FlaskConical,
                title: "Backtest Lab",
                desc: "Simulate stop-loss, take-profit, and confidence filters vs. Buy & Hold with Sharpe & drawdown.",
                color: "#f59e0b",
              },
            ].map(({ icon: Icon, title, desc, color }) => (
              <div key={title} className="card-subtle p-5 space-y-3">
                <div
                  className="h-9 w-9 rounded-lg flex items-center justify-center"
                  style={{ background: `${color}22`, color }}
                >
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <h3 className="font-semibold text-sm">{title}</h3>
                <p className="text-xs leading-relaxed" style={{ color: "var(--muted)" }}>
                  {desc}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t py-6 text-center text-xs" style={{ borderColor: "var(--border)", color: "var(--muted)" }}>
        QuantPulse AI · Educational ML Showcase · FastAPI + scikit-learn + PostgreSQL + Next.js
      </footer>
    </div>
  );
}
