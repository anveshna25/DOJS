import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DataTable } from "../components/DataTable";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface OverviewData {
  totalRuns: number;
  runsByStatus: Record<string, number>;
  workersOnline: number;
  workersTotal: number;
  busySlots: number;
  totalSlots: number;
  totalQueueDepth: number;
  queueDepthByQueue: Record<string, number>;
  activeLeases: number;
  dlqUnresolved: number;
  retries24h: number;
  successRate24h: number;
  failed24h: number;
  p95TaskDurationMs: number;
  redisConnected: boolean;
}

interface ExecutionSummary {
  id: string;
  executionCode: string;
  status: string;
  triggerSource: string;
  startedAt: string | null;
  createdAt: string;
  durationMs: number | null;
  workflow?: { id: string; name: string; slug: string } | null;
  job?: { id: string; name: string; slug: string } | null;
  taskRuns: Array<{ id: string; taskKey: string; status: string }>;
}

interface TimeseriesData {
  hourly: Array<{ hour: string; completed: number; retried: number; failed: number }>;
}

interface WorkflowOption {
  id: string;
  name: string;
  slug: string;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canTrigger = useAuthStore((s) => s.can("workflows:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [triggerOpen, setTriggerOpen] = useState(false);
  const [selectedWfId, setSelectedWfId] = useState("");
  const [payloadText, setPayloadText] = useState('{\n  "period": "2026-11"\n}');
  const [triggerError, setTriggerError] = useState<string | null>(null);

  const { data: overviewRes, refetch: refetchOverview } = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => apiRequest<OverviewData>("/analytics/overview"),
    refetchInterval: 10000,
  });

  const { data: tsRes } = useQuery({
    queryKey: ["analytics", "timeseries"],
    queryFn: () => apiRequest<TimeseriesData>("/analytics/timeseries"),
    refetchInterval: 15000,
  });

  const { data: runsRes, isLoading: runsLoading, error: runsErr } = useQuery({
    queryKey: ["executions", "recent"],
    queryFn: () => apiRequest<ExecutionSummary[]>("/executions?limit=8"),
  });

  const { data: wfRes } = useQuery({
    queryKey: ["workflows", "options"],
    queryFn: () => apiRequest<WorkflowOption[]>("/workflows"),
    enabled: triggerOpen,
  });

  const triggerMutation = useMutation({
    mutationFn: async () => {
      const wfId = selectedWfId || wfRes?.data[0]?.id;
      if (!wfId) throw new Error("Select a workflow to execute");
      let inputPayload: Record<string, unknown> = {};
      if (payloadText.trim()) {
        inputPayload = JSON.parse(payloadText) as Record<string, unknown>;
      }
      return apiRequest<{ id: string; executionCode: string }>(`/workflows/${wfId}/trigger`, {
        method: "POST",
        body: JSON.stringify({ inputPayload }),
      });
    },
    onSuccess: (res) => {
      setTriggerOpen(false);
      setTriggerError(null);
      void queryClient.invalidateQueries({ queryKey: ["executions"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      pushToast({ tone: "success", title: `Triggered ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
    onError: (err) => {
      setTriggerError((err as Error).message);
    },
  });

  const ov = overviewRes?.data;
  const hourly = tsRes?.data.hourly ?? [];
  const queueEntries = Object.entries(ov?.queueDepthByQueue ?? {});
  const maxQueue = Math.max(1, ...queueEntries.map(([, v]) => v));

  const runCounts = ov?.runsByStatus ?? {};
  const completedCount = runCounts.COMPLETED ?? 0;
  const runningCount = (runCounts.RUNNING ?? 0) + (runCounts.RETRYING ?? 0);
  const pendingCount = runCounts.PENDING ?? 0;
  const failedCount = (runCounts.FAILED ?? 0) + (runCounts.DEAD_LETTER ?? 0);
  const totalDist = Math.max(1, completedCount + runningCount + pendingCount + failedCount);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight">Control plane overview</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Authoritative PostgreSQL orchestration state paired with Redis dispatch telemetry
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void refetchOverview()} className="dojs-btn">
            <RefreshCw size={14} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {canTrigger && (
            <button
              type="button"
              onClick={() => setTriggerOpen(true)}
              className="dojs-btn dojs-btn-primary"
            >
              <Play size={14} aria-hidden="true" />
              <span>Trigger workflow</span>
            </button>
          )}
        </div>
      </div>

      {/* Dense Operational Telemetry Strip */}
      <section
        aria-label="Live cluster metrics"
        className="surface-panel grid grid-cols-2 divide-y divide-[var(--border-subtle)] sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0"
      >
        {[
          { label: "Queue depth", value: ov?.totalQueueDepth ?? 0 },
          { label: "Workers online", value: `${ov?.workersOnline ?? 0}/${ov?.workersTotal ?? 0}` },
          { label: "Active leases", value: ov?.activeLeases ?? 0 },
          { label: "Task p95 duration", value: formatDuration(ov?.p95TaskDurationMs) },
          { label: "Success rate 24h", value: `${ov?.successRate24h ?? 100}%`, tone: "var(--ok-fg)" },
          {
            label: "Unresolved DLQ",
            value: ov?.dlqUnresolved ?? 0,
            tone: (ov?.dlqUnresolved ?? 0) > 0 ? "var(--err-fg)" : undefined,
          },
        ].map((item) => (
          <div key={item.label} className="px-4 py-3">
            <div className="text-[12px]" style={{ color: "var(--text-muted)" }}>
              {item.label}
            </div>
            <div
              className="font-mono-num mt-1 text-[18px] font-semibold"
              style={{ color: item.tone ?? "var(--text-primary)" }}
            >
              {item.value}
            </div>
          </div>
        ))}
      </section>

      {/* Primary Charts Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* 24h Hourly Throughput Chart */}
        <section className="surface-panel p-4 xl:col-span-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold">Task attempts by hour (24h)</h2>
            <div className="font-mono-num flex items-center gap-3 text-[11.5px]" style={{ color: "var(--text-secondary)" }}>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: "var(--ok-fg)" }} />
                Completed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: "var(--warn-fg)" }} />
                Retried
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: "var(--err-fg)" }} />
                Failed
              </span>
            </div>
          </div>
          <div style={{ width: "100%", height: 185 }}>
            <ResponsiveContainer>
              <AreaChart data={hourly} margin={{ top: 6, right: 16, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                <XAxis
                  dataKey="hour"
                  tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }}
                  axisLine={{ stroke: "#272C35" }}
                  tickLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--bg-surface-2)",
                    border: "1px solid var(--border-strong)",
                    borderRadius: 6,
                    fontSize: 12,
                    fontFamily: "var(--font-mono)",
                  }}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="completed"
                  stroke="#3EC98A"
                  fill="#3EC98A"
                  fillOpacity={0.14}
                  strokeWidth={1.75}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="retried"
                  stroke="#E0AD4A"
                  fill="none"
                  strokeWidth={1.5}
                />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="failed"
                  stroke="#ED6A62"
                  fill="none"
                  strokeWidth={1.5}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Queue Depth Breakdown */}
        <section className="surface-panel p-4 xl:col-span-3">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Queue depth</h2>
            <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
              total {ov?.totalQueueDepth ?? 0}
            </span>
          </div>
          <div className="space-y-3 pt-1">
            {queueEntries.map(([name, depth]) => (
              <div key={name} className="space-y-1">
                <div className="font-mono-num flex justify-between text-[12px]">
                  <span style={{ color: "var(--text-secondary)" }}>{name}</span>
                  <span>{depth}</span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-xs"
                  style={{ backgroundColor: "var(--bg-canvas)" }}
                >
                  <div
                    className="h-full rounded-xs"
                    style={{
                      width: `${depth > 0 ? Math.max(4, (depth / maxQueue) * 100) : 0}%`,
                      backgroundColor: name === "pdf-render" && depth > 0 ? "var(--warn-fg)" : "var(--active-fg)",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Run Status Proportion (Stacked Horizontal Bar) */}
        <section className="surface-panel flex flex-col justify-between p-4 xl:col-span-3">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-semibold">Executions breakdown</h2>
              <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
                {ov?.totalRuns ?? 0} total
              </span>
            </div>

            <div
              className="flex h-3 w-full overflow-hidden rounded-sm"
              style={{ backgroundColor: "var(--bg-canvas)" }}
              role="img"
              aria-label={`Executions breakdown: ${completedCount} completed, ${runningCount} active, ${pendingCount} pending, ${failedCount} failed`}
            >
              {completedCount > 0 && (
                <div style={{ width: `${(completedCount / totalDist) * 100}%`, backgroundColor: "var(--ok-fg)" }} />
              )}
              {runningCount > 0 && (
                <div style={{ width: `${(runningCount / totalDist) * 100}%`, backgroundColor: "var(--active-fg)" }} />
              )}
              {pendingCount > 0 && (
                <div style={{ width: `${(pendingCount / totalDist) * 100}%`, backgroundColor: "var(--neutral-fg)" }} />
              )}
              {failedCount > 0 && (
                <div style={{ width: `${(failedCount / totalDist) * 100}%`, backgroundColor: "var(--err-fg)" }} />
              )}
            </div>
          </div>

          <dl className="font-mono-num mt-4 grid grid-cols-2 gap-y-2 text-[12px]">
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Completed</dt>
              <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{completedCount}</dd>
            </div>
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Active</dt>
              <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{runningCount}</dd>
            </div>
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Pending</dt>
              <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{pendingCount}</dd>
            </div>
            <div>
              <dt style={{ color: "var(--text-muted)" }}>Failed / DLQ</dt>
              <dd className="font-medium" style={{ color: "var(--text-primary)" }}>{failedCount}</dd>
            </div>
          </dl>

          <div
            className="font-mono-num mt-3 pt-2.5 text-[11.5px]"
            style={{ borderTop: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}
          >
            Redis dispatch bus: {ov?.redisConnected ? "online" : "degraded (PG fallback active)"}
          </div>
        </section>
      </div>

      {/* Recent Runs Table */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Recent workflow executions</h2>
          <Link
            to="/executions"
            className="text-[13px] font-medium hover:underline"
            style={{ color: "var(--active-fg)" }}
          >
            View all executions
          </Link>
        </div>

        <DataTable
          caption="Recent workflow and standalone job executions"
          loading={runsLoading}
          error={runsErr ? (runsErr as Error).message : null}
          rows={runsRes?.data ?? []}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/executions/${r.id}`)}
          emptyTitle="No executions yet"
          emptyDescription="Trigger the Monthly Report Generation workflow or a standalone job to watch live distributed scheduling across your workers."
          emptyAction={
            canTrigger ? (
              <button
                type="button"
                onClick={() => setTriggerOpen(true)}
                className="dojs-btn dojs-btn-primary"
              >
                Trigger workflow now
              </button>
            ) : undefined
          }
          columns={[
            {
              key: "code",
              header: "Run ID",
              sortValue: (r) => r.executionCode,
              render: (r) => (
                <span className="font-mono-num font-medium" style={{ color: "var(--active-fg)" }}>
                  {r.executionCode}
                </span>
              ),
            },
            {
              key: "target",
              header: "Workflow / job",
              sortValue: (r) => r.workflow?.slug ?? r.job?.slug ?? "",
              render: (r) => (
                <span>{r.workflow?.name ?? r.job?.name ?? "Ad-hoc"}</span>
              ),
            },
            {
              key: "status",
              header: "Status",
              sortValue: (r) => r.status,
              render: (r) => <StatusBadge status={r.status} />,
            },
            {
              key: "stages",
              header: "DAG task progress",
              render: (r) => (
                <div className="flex items-center gap-1" title={`${r.taskRuns.length} tasks`}>
                  {r.taskRuns.map((t) => {
                    const bg =
                      t.status === "SUCCEEDED"
                        ? "var(--ok-fg)"
                        : t.status === "RUNNING"
                          ? "var(--active-fg)"
                          : t.status === "RETRYING"
                            ? "var(--warn-fg)"
                            : t.status === "FAILED" || t.status === "DEAD_LETTER"
                              ? "var(--err-fg)"
                              : "var(--border-strong)";
                    return (
                      <span
                        key={t.id}
                        title={`${t.taskKey}: ${t.status}`}
                        className="inline-block h-2.5 w-2.5 rounded-xs"
                        style={{ backgroundColor: bg }}
                      />
                    );
                  })}
                </div>
              ),
            },
            {
              key: "trigger",
              header: "Trigger",
              render: (r) => (
                <span className="font-mono-num text-[12px]" style={{ color: "var(--text-secondary)" }}>
                  {r.triggerSource}
                </span>
              ),
            },
            {
              key: "started",
              header: "Created",
              sortValue: (r) => new Date(r.createdAt).getTime(),
              render: (r) => (
                <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
                  {formatTimestamp(r.startedAt ?? r.createdAt)}
                </span>
              ),
            },
            {
              key: "duration",
              header: "Duration",
              align: "right",
              sortValue: (r) => r.durationMs ?? -1,
              render: (r) => (
                <span className="font-mono-num text-[12px]">{formatDuration(r.durationMs)}</span>
              ),
            },
          ]}
        />
      </section>

      <ModalDialog open={triggerOpen} onClose={() => setTriggerOpen(false)} title="Trigger workflow run">
        <div className="space-y-4">
          <div>
            <label htmlFor="wf-select" className="mb-1 block text-[13px] font-medium">
              Workflow
            </label>
            <select
              id="wf-select"
              value={selectedWfId || wfRes?.data[0]?.id || ""}
              onChange={(e) => setSelectedWfId(e.target.value)}
              className="dojs-input w-full"
            >
              {(wfRes?.data ?? []).map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name} ({wf.slug})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="wf-payload" className="mb-1 block text-[13px] font-medium">
              Input payload JSON
            </label>
            <textarea
              id="wf-payload"
              rows={5}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              className="dojs-input font-mono-num w-full text-[12.5px]"
            />
          </div>

          {triggerError && (
            <p className="text-[13px]" style={{ color: "var(--err-fg)" }}>
              {triggerError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTriggerOpen(false)} className="dojs-btn">
              Cancel
            </button>
            <button
              type="button"
              disabled={triggerMutation.isPending}
              onClick={() => triggerMutation.mutate()}
              className="dojs-btn dojs-btn-primary"
            >
              {triggerMutation.isPending ? "Launching..." : "Launch execution"}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
