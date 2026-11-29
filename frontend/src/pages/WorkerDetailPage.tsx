import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatRelativeAge, formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";

interface WorkerDetail {
  id: string;
  workerCode: string;
  hostname: string;
  pid: number;
  version: string;
  status: string;
  concurrency: number;
  activeTaskCount: number;
  cpuLoadPercent: number;
  memoryUsageMb: number;
  completedCount: number;
  failedCount: number;
  capabilitiesJson: string[];
  queuesJson: string[];
  lastHeartbeatAt: string;
  registeredAt: string;
  heartbeats: Array<{
    id: string;
    sequence: number;
    cpuLoadPercent: number;
    memoryUsageMb: number;
    activeTaskCount: number;
    recordedAt: string;
  }>;
  leases: Array<{
    id: string;
    fencingToken: number;
    status: string;
    acquiredAt: string;
    expiresAt: string;
    taskRun: { id: string; taskKey: string; status: string };
  }>;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    fencingToken: number;
    status: string;
    errorMessage: string | null;
    durationMs: number | null;
    startedAt: string;
    taskRun: {
      id: string;
      taskKey: string;
      workflowExecution: { id: string; executionCode: string };
    };
  }>;
}

export function WorkerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const canControl = useAuthStore((s) => s.can("workers:control"));

  const { data, isLoading, error } = useQuery({
    queryKey: ["worker", id],
    queryFn: () => apiRequest<WorkerDetail>(`/workers/${id}`),
    refetchInterval: 4000,
  });

  const drainMut = useMutation({
    mutationFn: (drain: boolean) =>
      apiRequest(`/workers/${id}/${drain ? "drain" : "resume"}`, { method: "POST" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["worker", id] }),
  });

  if (isLoading) return <div className="surface-panel p-6">Loading worker telemetry…</div>;
  if (error || !data) {
    return (
      <div className="surface-panel p-6" style={{ color: "var(--err-fg)" }}>
        {(error as Error)?.message ?? "Worker not found"}
      </div>
    );
  }

  const w = data.data;
  const chartData = [...w.heartbeats]
    .reverse()
    .map((h) => ({
      time: formatTimestamp(h.recordedAt).slice(6),
      cpu: h.cpuLoadPercent,
      mem: Math.round(h.memoryUsageMb),
    }));

  return (
    <div className="space-y-5">
      <div className="surface-panel flex flex-wrap items-start justify-between gap-4 p-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-mono-num text-[18px] font-semibold">{w.workerCode}</h1>
            <StatusBadge status={w.status} />
          </div>
          <div className="font-mono-num mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
            <span>host: {w.hostname} (pid {w.pid})</span>
            <span>slots: {w.activeTaskCount}/{w.concurrency}</span>
            <span>queues: {(w.queuesJson ?? []).join(", ")}</span>
            <span>last heartbeat: {formatRelativeAge(w.lastHeartbeatAt)}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(w.capabilitiesJson ?? []).map((cap) => (
              <span
                key={cap}
                className="font-mono-num rounded px-1.5 py-0.5 text-[11px]"
                style={{ backgroundColor: "var(--bg-surface-2)", border: "1px solid var(--border-subtle)" }}
              >
                {cap}
              </span>
            ))}
          </div>
        </div>

        {canControl && w.status !== "OFFLINE" && (
          <button
            type="button"
            onClick={() => drainMut.mutate(w.status !== "DRAINING")}
            className="dojs-btn"
          >
            {w.status === "DRAINING" ? "Resume claiming" : "Drain worker"}
          </button>
        )}
      </div>

      <section className="surface-panel p-4">
        <h2 className="mb-3 text-[14px] font-semibold">Heartbeat telemetry (CPU % and RSS MB)</h2>
        <div style={{ width: "100%", height: 180 }}>
          <ResponsiveContainer>
            <LineChart data={chartData}>
              <XAxis dataKey="time" tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
              <YAxis tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
              <Tooltip
                contentStyle={{ backgroundColor: "var(--bg-surface-2)", border: "1px solid var(--border-strong)", fontSize: 12 }}
              />
              <Line isAnimationActive={false} type="monotone" dataKey="cpu" stroke="#64A8FF" dot={false} strokeWidth={1.75} name="CPU %" />
              <Line isAnimationActive={false} type="monotone" dataKey="mem" stroke="#3EC98A" dot={false} strokeWidth={1.75} name="RSS MB" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="surface-panel p-4">
          <h2 className="mb-2 text-[14px] font-semibold">Lease ledger</h2>
          <table className="dojs-table">
            <thead>
              <tr>
                <th>Fence</th>
                <th>Task</th>
                <th>Status</th>
                <th>Acquired</th>
              </tr>
            </thead>
            <tbody>
              {w.leases.map((l) => (
                <tr key={l.id}>
                  <td className="font-mono-num">#{l.fencingToken}</td>
                  <td className="font-mono-num">
                    <Link to={`/tasks/${l.taskRun.id}`} style={{ color: "var(--active-fg)" }} className="hover:underline">
                      {l.taskRun.taskKey}
                    </Link>
                  </td>
                  <td><StatusBadge status={l.status} /></td>
                  <td className="font-mono-num text-[12px]">{formatTimestamp(l.acquiredAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="surface-panel p-4">
          <h2 className="mb-2 text-[14px] font-semibold">Attempt history</h2>
          <table className="dojs-table">
            <thead>
              <tr>
                <th>Run</th>
                <th>Task</th>
                <th>Status</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {w.attempts.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono-num text-[12px]">
                    <Link to={`/executions/${a.taskRun.workflowExecution.id}`} style={{ color: "var(--active-fg)" }} className="hover:underline">
                      {a.taskRun.workflowExecution.executionCode}
                    </Link>
                  </td>
                  <td className="font-mono-num">{a.taskRun.taskKey}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="font-mono-num">{formatDuration(a.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
