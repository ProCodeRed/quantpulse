"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Activity, ArrowRight } from "lucide-react";
import { useAuth } from "@/lib/providers";

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(email, fullName, password);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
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
          <h1 className="text-2xl font-semibold tracking-tight mt-2">Create account</h1>
          <p className="text-sm" style={{ color: "var(--muted)" }}>
            Train custom stock entry/exit models on your own datasets
          </p>
        </div>

        <div className="card p-6 space-y-5">
          {error && (
            <div className="px-3.5 py-2.5 rounded-lg text-xs" style={{ background: "var(--sell-soft)", color: "var(--sell)" }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Full name
              </label>
              <input
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Vipin Yadav"
                className="input-field w-full px-3.5 py-2.5 text-sm"
              />
            </div>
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
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="input-field w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 text-sm inline-flex items-center justify-center gap-2 cursor-pointer">
              {submitting ? "Creating..." : "Create account"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>

        <p className="text-center text-sm" style={{ color: "var(--muted)" }}>
          Already registered?{" "}
          <Link href="/login" className="font-medium hover:underline" style={{ color: "var(--accent-hover)" }}>
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
