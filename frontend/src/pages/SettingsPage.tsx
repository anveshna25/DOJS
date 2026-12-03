import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface RuntimeSettings {
  heartbeatTimeoutMs: number;
  defaultLeaseDurationMs: number;
  watchdogIntervalMs: number;
  reconcileIntervalMs: number;
  defaultMaxAttempts: number;
}

interface HealthData {
  status: string;
  postgres: boolean;
  redis: boolean;
  timestamp: string;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const canManage = useAuthStore((s) => s.can("settings:manage"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [form, setForm] = useState<RuntimeSettings>({
    heartbeatTimeoutMs: 15000,
    defaultLeaseDurationMs: 30000,
    watchdogIntervalMs: 2000,
    reconcileIntervalMs: 5000,
    defaultMaxAttempts: 3,
  });

  const { data: settingsRes } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiRequest<RuntimeSettings>("/settings"),
  });

  const { data: healthRes } = useQuery({
    queryKey: ["health"],
    queryFn: () => apiRequest<HealthData>("/health", { skipAuth: true }),
    refetchInterval: 5000,
  });

  useEffect(() => {
    if (settingsRes?.data) setForm(settingsRes.data);
  }, [settingsRes]);

  const saveMut = useMutation({
    mutationFn: (e: FormEvent) => {
      e.preventDefault();
      return apiRequest<RuntimeSettings>("/settings", {
        method: "PATCH",
        body: JSON.stringify(form),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
      pushToast({ tone: "success", title: "Runtime settings saved" });
    },
  });

  const h = healthRes?.data;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div>
        <h1 className="text-[19px] font-semibold">System settings & health</h1>
        <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
          Runtime orchestration thresholds persisted in PostgreSQL
        </p>
      </div>

      <section className="surface-panel p-4">
        <h2 className="mb-3 text-[14px] font-semibold">Dependency health probes</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>PostgreSQL store</div>
            <div className="mt-1"><StatusBadge status={h?.postgres ? "ONLINE" : "OFFLINE"} /></div>
          </div>
          <div>
            <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>Redis / BullMQ bus</div>
            <div className="mt-1"><StatusBadge status={h?.redis ? "ONLINE" : "DEGRADED"} /></div>
          </div>
          <div>
            <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>Cluster mode</div>
            <div className="font-mono-num mt-1 text-[13px]">{h?.status ?? "checking"}</div>
          </div>
        </div>
      </section>

      <form onSubmit={(e) => saveMut.mutate(e)} className="surface-panel space-y-4 p-5">
        <h2 className="text-[14px] font-semibold">Scheduler and lease tuning</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="s-hb" className="mb-1 block text-[13px] font-medium">
              Heartbeat timeout (ms)
            </label>
            <input
              id="s-hb"
              type="number"
              disabled={!canManage}
              value={form.heartbeatTimeoutMs}
              onChange={(e) => setForm((f) => ({ ...f, heartbeatTimeoutMs: Number(e.target.value) }))}
              className="dojs-input font-mono-num w-full"
            />
          </div>
          <div>
            <label htmlFor="s-lease" className="mb-1 block text-[13px] font-medium">
              Default lease window (ms)
            </label>
            <input
              id="s-lease"
              type="number"
              disabled={!canManage}
              value={form.defaultLeaseDurationMs}
              onChange={(e) => setForm((f) => ({ ...f, defaultLeaseDurationMs: Number(e.target.value) }))}
              className="dojs-input font-mono-num w-full"
            />
          </div>
          <div>
            <label htmlFor="s-wd" className="mb-1 block text-[13px] font-medium">
              Watchdog sweep interval (ms)
            </label>
            <input
              id="s-wd"
              type="number"
              disabled={!canManage}
              value={form.watchdogIntervalMs}
              onChange={(e) => setForm((f) => ({ ...f, watchdogIntervalMs: Number(e.target.value) }))}
              className="dojs-input font-mono-num w-full"
            />
          </div>
          <div>
            <label htmlFor="s-rec" className="mb-1 block text-[13px] font-medium">
              Redis reconciliation interval (ms)
            </label>
            <input
              id="s-rec"
              type="number"
              disabled={!canManage}
              value={form.reconcileIntervalMs}
              onChange={(e) => setForm((f) => ({ ...f, reconcileIntervalMs: Number(e.target.value) }))}
              className="dojs-input font-mono-num w-full"
            />
          </div>
          <div>
            <label htmlFor="s-max" className="mb-1 block text-[13px] font-medium">
              Default max attempts
            </label>
            <input
              id="s-max"
              type="number"
              disabled={!canManage}
              value={form.defaultMaxAttempts}
              onChange={(e) => setForm((f) => ({ ...f, defaultMaxAttempts: Number(e.target.value) }))}
              className="dojs-input font-mono-num w-full"
            />
          </div>
        </div>

        {canManage && (
          <div className="flex justify-end">
            <button type="submit" disabled={saveMut.isPending} className="dojs-btn dojs-btn-primary">
              {saveMut.isPending ? "Saving..." : "Save settings"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
