"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { BrainCircuit, CheckCircle2, Play, RotateCcw } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AppShell } from "@/components/AppShell";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/providers";
import type { AlgorithmChoice, ModelVersion, TrainResponse } from "@/lib/types";

const CM_LABELS = ["SELL", "HOLD", "BUY"];

export default function ModelsPage() {
  const { user } = useAuth();
  const [models, setModels] = useState<ModelVersion[]>([]);
  const [algorithm, setAlgorithm] = useState<AlgorithmChoice>("gradient_boosting");
  const [horizon, setHorizon] = useState(5);
  const [buyThr, setBuyThr] = useState(2.0);
  const [sellThr, setSellThr] = useState(-2.0);
  const [forcePromote, setForcePromote] = useState(false);
  const [training, setTraining] = useState(false);
  const [banner, setBanner] = useState<TrainResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    const list = await api.listModels();
    setModels(list);
  }, []);

  useEffect(() => {
    if (user) loadModels().catch(() => {});
  }, [user, loadModels]);

  const handleTrain = async (e: FormEvent) => {
    e.preventDefault();
    setTraining(true);
    setError(null);
    setBanner(null);
    try {
      const res = await api.trainModel({
        algorithm,
        horizon_days: horizon,
        buy_threshold_pct: buyThr,
        sell_threshold_pct: sellThr,
        force_promote: forcePromote,
      });
      setBanner(res);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Training failed.");
    } finally {
      setTraining(false);
    }
  };

  const handleActivate = async (modelId: number) => {
    await api.activateModel(modelId);
    await loadModels();
  };

  const active = models.find((m) => m.is_active) || models[0] || null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight flex items-center gap-2.5">
            <BrainCircuit className="h-6 w-6 text-emerald-400" />
            Model Studio &amp; Registry
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>
            Train new scikit-learn models on demand with champion-challenger promotion, metrics, and version rollback.
          </p>
        </div>

        {banner && (
          <div
            className="card px-4 py-3 text-xs font-medium flex items-center gap-2"
            style={{
              background: banner.promoted ? "var(--buy-soft)" : "var(--blue-soft)",
              color: banner.promoted ? "var(--buy)" : "var(--blue)",
              borderColor: "transparent",
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {banner.message}
          </div>
        )}
        {error && (
          <div className="card px-4 py-3 text-xs" style={{ background: "var(--sell-soft)", color: "var(--sell)" }}>
            {error}
          </div>
        )}

        {/* Retrain Controls */}
        <form onSubmit={handleTrain} className="card p-5 space-y-4">
          <h2 className="font-semibold text-sm">Train New Model Version</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                Algorithm
              </label>
              <select
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value as AlgorithmChoice)}
                className="input-field w-full px-3 py-2 text-xs font-medium"
              >
                <option value="random_forest">Random Forest</option>
                <option value="gradient_boosting">Gradient Boosting</option>
                <option value="extra_trees">Extra Trees</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                Horizon (days ahead)
              </label>
              <input type="number" min={1} max={20} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
            </div>
            <div className="space-y-1">
              <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                BUY Threshold (+%)
              </label>
              <input type="number" step={0.5} min={0.5} max={15} value={buyThr} onChange={(e) => setBuyThr(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
            </div>
            <div className="space-y-1">
              <label className="text-[11px]" style={{ color: "var(--muted)" }}>
                SELL Threshold (-%)
              </label>
              <input type="number" step={0.5} min={-15} max={-0.5} value={sellThr} onChange={(e) => setSellThr(Number(e.target.value))} className="input-field w-full px-3 py-2 text-xs tabular-nums" />
            </div>
            <button type="submit" disabled={training} className="btn-primary py-2.5 px-4 text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <Play className="h-3.5 w-3.5" />
              {training ? "Training..." : "Train Model"}
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer" style={{ color: "var(--text-secondary)" }}>
            <input type="checkbox" checked={forcePromote} onChange={(e) => setForcePromote(e.target.checked)} className="accent-emerald-500" />
            Force promote to active (bypass champion F1 comparison gate)
          </label>
        </form>

        {/* Active Model Evaluation */}
        {active && (
          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 card p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-semibold text-sm">Feature Importances — {active.version_tag}</h2>
                  <p className="text-xs mt-0.5" style={{ color: "var(--muted)" }}>
                    Top engineered technical indicators driving entry/exit predictions
                  </p>
                </div>
                <span className="text-[10px] font-semibold uppercase px-2.5 py-1 rounded-full" style={{ background: "var(--buy-soft)", color: "var(--buy)" }}>
                  {active.algorithm.replace("_", " ")}
                </span>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={active.feature_importance.slice(0, 10)}
                    layout="vertical"
                    margin={{ top: 0, right: 16, left: 28, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                    <XAxis type="number" tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis dataKey="feature" type="category" width={108} tick={{ fill: "var(--text-secondary)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--border-strong)",
                        borderRadius: 10,
                        fontSize: 12,
                        color: "var(--text)",
                      }}
                    />
                    <Bar dataKey="importance" fill="#10b981" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 card p-5 sm:p-6 space-y-4">
              <h2 className="font-semibold text-sm">Holdout Metrics &amp; Confusion Matrix</h2>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: "Accuracy", val: active.accuracy },
                  { label: "Macro F1", val: active.f1_macro },
                  { label: "Precision", val: active.precision_macro },
                  { label: "Recall", val: active.recall_macro },
                ].map((m) => (
                  <div key={m.label} className="card-subtle p-3">
                    <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                      {m.label}
                    </p>
                    <p className="text-xl font-semibold tabular-nums mt-0.5">{(m.val * 100).toFixed(1)}%</p>
                  </div>
                ))}
              </div>

              {active.confusion_matrix.length === 3 && (
                <div className="space-y-2 pt-1">
                  <p className="text-[11px]" style={{ color: "var(--muted)" }}>
                    Rows = Actual · Cols = Predicted ({active.test_samples} holdout bars)
                  </p>
                  <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
                    <div />
                    {CM_LABELS.map((lbl) => (
                      <div key={lbl} className="font-semibold opacity-70">
                        {lbl}
                      </div>
                    ))}
                    {active.confusion_matrix.map((row, ri) => (
                      <div key={ri} className="contents">
                        <div className="flex items-center justify-end pr-2 font-semibold opacity-70">
                          {CM_LABELS[ri]}
                        </div>
                        {row.map((val, ci) => (
                          <div
                            key={`${ri}-${ci}`}
                            className="py-3 rounded-lg font-semibold tabular-nums"
                            style={{
                              background: ri === ci ? "var(--buy-soft)" : "var(--surface-2)",
                              color: ri === ci ? "var(--buy)" : "var(--text-secondary)",
                            }}
                          >
                            {val}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Model Registry Table */}
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 border-b" style={{ borderColor: "var(--border)" }}>
            <h2 className="font-semibold text-sm">Version Registry ({models.length} versions)</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr style={{ background: "var(--surface-2)", color: "var(--muted)" }}>
                  <th className="py-2.5 px-4 font-medium">Version</th>
                  <th className="py-2.5 px-4 font-medium">Algorithm</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Acc</th>
                  <th className="py-2.5 px-4 font-medium">Macro F1</th>
                  <th className="py-2.5 px-4 font-medium">Samples</th>
                  <th className="py-2.5 px-4 font-medium">Trigger</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => (
                  <tr key={m.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                    <td className="py-2.5 px-4 font-mono font-semibold">{m.version_tag}</td>
                    <td className="py-2.5 px-4 capitalize">{m.algorithm.replace("_", " ")}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full"
                        style={{
                          background: m.is_active ? "var(--buy-soft)" : m.status === "candidate" ? "var(--blue-soft)" : "var(--surface-2)",
                          color: m.is_active ? "var(--buy)" : m.status === "candidate" ? "var(--blue)" : "var(--muted)",
                        }}
                      >
                        {m.is_active ? "Active" : m.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 tabular-nums">{(m.accuracy * 100).toFixed(1)}%</td>
                    <td className="py-2.5 px-4 tabular-nums font-semibold">{(m.f1_macro * 100).toFixed(1)}%</td>
                    <td className="py-2.5 px-4 tabular-nums">
                      {m.train_samples} / {m.test_samples}
                    </td>
                    <td className="py-2.5 px-4" style={{ color: "var(--muted)" }}>
                      {m.trigger_reason}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {m.is_active ? (
                        <span className="text-[11px]" style={{ color: "var(--buy)" }}>
                          Champion
                        </span>
                      ) : (
                        <button
                          onClick={() => handleActivate(m.id)}
                          className="btn-ghost px-2.5 py-1 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" /> Promote
                        </button>
                      )}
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
