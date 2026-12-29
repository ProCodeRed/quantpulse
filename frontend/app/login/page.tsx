"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Activity, ArrowRight, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/providers";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await login("demo@quantpulse.ai", "QuantPulse123!");
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo login unavailable.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <Link href="/" className="h-11 w-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-sky-500 flex items-center justify-center text-white">
            <Activity className="h-5 w-5" />
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight mt-2">Sign in to QuantPulse</h1>
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            Access live ML entry/exit signals, CSV uploads, and model studio
          </p>
        </div>

        <div className="card p-6 space-y-5">
          <button
            type="button"
            onClick={handleDemo}
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
            style={{
              background: "var(--accent-soft)",
              color: "var(--accent-hover)",
              border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)",
            }}
          >
            <Sparkles className="h-4 w-4" />
            Try Demo Account (Maya Patel)
          </button>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg text-xs" style={{ background: "var(--sell-soft)", color: "var(--sell)" }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input-field w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="input-field w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 text-sm inline-flex items-center justify-center gap-2 cursor-pointer">
              {submitting ? "Signing in..." : "Sign in"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="text-center text-xs" style={{ color: "var(--muted)" }}>
            Demo: <span className="font-mono">demo@quantpulse.ai</span> / <span className="font-mono">QuantPulse123!</span>
          </p>
        </div>

        <p className="text-center text-sm" style={{ color: "var(--muted)" }}>
          No account yet?{" "}
          <Link href="/register" className="font-medium hover:underline" style={{ color: "var(--accent-hover)" }}>
            Register
          </Link>
        </p>
      </div>
    </div>
  );
}
