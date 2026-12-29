"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  Briefcase,
  CandlestickChart,
  DatabaseZap,
  FlaskConical,
  LogOut,
  Menu,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { useAuth, useTheme } from "@/lib/providers";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Market Signals", icon: Activity },
  { href: "/portfolio", label: "My Portfolio", icon: Briefcase },
  { href: "/analyzer", label: "Entry / Exit Analyzer", icon: CandlestickChart },
  { href: "/backtest", label: "Backtest Lab", icon: FlaskConical },
  { href: "/data", label: "Data & CSV Upload", icon: DatabaseZap },
  { href: "/models", label: "Model Studio", icon: BrainCircuit },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Activity className="h-7 w-7 text-emerald-400 animate-pulse" />
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            Loading QuantPulse AI...
          </p>
        </div>
      </div>
    );
  }

  const initials = user.full_name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const Sidebar = (
    <div className="flex flex-col h-full p-4">
      <Link href="/dashboard" className="flex items-center gap-2.5 px-2 py-1.5 mb-6">
        <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center text-white shadow-sm">
          <Activity className="h-4 w-4" />
        </div>
        <div className="leading-none">
          <span className="font-semibold tracking-tight text-sm block">QuantPulse</span>
          <span className="text-[11px] mt-0.5 block" style={{ color: "var(--muted)" }}>
            ML Signal Engine
          </span>
        </div>
      </Link>

      <nav className="flex-1 space-y-1">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors"
              style={{
                background: active ? "var(--accent-soft)" : "transparent",
                color: active ? "var(--accent-hover)" : "var(--text-secondary)",
              }}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="pt-4 mt-4 border-t space-y-2.5" style={{ borderColor: "var(--border)" }}>
        <div
          className="px-3 py-2 rounded-xl text-[10px] leading-relaxed flex items-start gap-2"
          style={{ background: "var(--hold-soft)", color: "var(--hold)" }}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>Educational ML showcase only — not financial advice.</span>
        </div>

        <button
          onClick={toggleTheme}
          className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
          style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text-secondary)" }}
        >
          <span className="flex items-center gap-2">
            {theme === "dark" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            {theme === "dark" ? "Terminal Dark" : "Daylight"}
          </span>
          <span className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>
            Switch
          </span>
        </button>

        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <div className="h-8 w-8 rounded-full bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center text-white text-xs font-semibold shrink-0">
            {initials || "QP"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium truncate">{user.full_name}</p>
            <p className="text-[11px] truncate" style={{ color: "var(--muted)" }}>
              {user.email}
            </p>
          </div>
          <button
            onClick={() => {
              logout();
              router.replace("/login");
            }}
            title="Sign out"
            className="p-1.5 rounded-lg hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
            style={{ color: "var(--muted)" }}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex">
      <aside
        className="hidden md:block w-62 shrink-0 sticky top-0 h-screen border-r"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        {Sidebar}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] h-full border-r z-10" style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
            <button onClick={() => setMobileOpen(false)} className="absolute top-4 right-4 p-1.5" style={{ color: "var(--muted)" }}>
              <X className="h-5 w-5" />
            </button>
            {Sidebar}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-3 border-b"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        >
          <button onClick={() => setMobileOpen(true)} className="p-1.5">
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-semibold text-sm flex items-center gap-1.5">
            <Activity className="h-4 w-4 text-emerald-400" />
            QuantPulse AI
          </span>
          <button onClick={toggleTheme} className="p-1.5" style={{ color: "var(--muted)" }}>
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
