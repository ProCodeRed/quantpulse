"use client";

import type { SignalLabel } from "@/lib/types";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

export function SignalBadge({
  signal,
  confidence,
  size = "md",
}: {
  signal: SignalLabel;
  confidence?: number;
  size?: "sm" | "md" | "lg";
}) {
  const styles =
    signal === "BUY"
      ? { bg: "var(--buy-soft)", color: "var(--buy)", icon: ArrowUpRight }
      : signal === "SELL"
      ? { bg: "var(--sell-soft)", color: "var(--sell)", icon: ArrowDownRight }
      : { bg: "var(--hold-soft)", color: "var(--hold)", icon: Minus };

  const Icon = styles.icon;
  const pad = size === "lg" ? "px-3.5 py-1.5 text-sm" : size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-xs";

  return (
    <span
      className={`inline-flex items-center gap-1 font-semibold rounded-full tracking-wide tabular-nums ${pad}`}
      style={{ background: styles.bg, color: styles.color }}
    >
      <Icon className={size === "lg" ? "h-4 w-4" : "h-3 w-3"} />
      {signal}
      {confidence !== undefined && (
        <span className="opacity-85 ml-0.5">{Math.round(confidence * 100)}%</span>
      )}
    </span>
  );
}
