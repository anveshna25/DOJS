import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, StopCircle } from "lucide-react";
import { DagViewer } from "../components/DagViewer";
import { GanttTimeline } from "../components/GanttTimeline";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp, prettyJson } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface TaskRunDetail {
  id: string;
  workflowNodeId: string | null;
  taskKey: string;
  label: string;
  handler: string;
  queueName: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  fencingToken: number;
  inputPayloadJson: unknown;
  outputPayloadJson: unknown;
  lastErrorMessage: string | null;
  lastErrorClass: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    fencingToken: number;
    status: string;
    errorClass: string | null;
    errorMessage: string | null;
    durationMs: number | null;
    startedAt: string;
    endedAt: string | null;
    worker?: { id: string; workerCode: string } | null;
  }>;
  leases: Array<{
    id: string;
    fencingToken: number;
    status: string;
    acquiredAt: string;
    expiresAt: string;
    releasedAt: string | null;
    worker?: { id: string; workerCode: string } | null;
  }>;
}

interface ExecutionDetail {
  id: string;
  executionCode: string;
  status: string;
  triggerSource: string;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  durationMs: number | null;
  workflow?: { id: string; name: string; slug: string } | null;
  workflowVersion?: {
    versionNumber: number;
    nodes: Array<{ id: string; nodeKey: string; label: string; handler: string; positionX: number; positionY: number }>;
    dependencies: Array<{ id: string; upstreamNodeId: string; downstreamNodeId: string; condition: string }>;
  } | null;
  job?: { id: string; name: string; slug: string } | null;
  triggeredBy?: { name: string; email: string } | null;
  taskRuns: TaskRunDetail[];
  logs: Array<{
    id: string;
    taskRunId: string | null;
    level: string;
    eventType: string;
    message: string;
    timestamp: string;
    worker?: { workerCode: string } | null;
  }>;
}

export function ExecutionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const canControl = useAuthStore((s) => s.can("executions:control"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "tasks" | "logs">("overview");

  const { data, isLoading, error } = useQuery({
    queryKey: ["execution", id],
    queryFn: () => apiRequest<ExecutionDetail>(`/executions/${id}`),
    refetchInterval: 3000,
  });

  const cancelMut = useMutation({
    mutationFn: () => apiRequest(`/executions/${id}/cancel`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["execution", id] });
      pushToast({ tone: "warn", title: "Execution cancelled" });
    },
  });

  const rerunMut = useMutation({
    mutationFn: () => apiRequest(`/executions/${id}/rerun-failed`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["execution", id] });
      pushToast({ tone: "success", title: "Re-queued failed tasks" });
    },
  });

  const exec = data?.data;

  const orderedTasks = useMemo(() => {
    if (!exec) return [];
    const nodePos = new Map(
      (exec.workflowVersion?.nodes ?? []).map((n) => [n.nodeKey, { x: n.positionX, y: n.positionY }]),
    );
    return [...exec.taskRuns].sort((a, b) => {
      const sa = a.startedAt ? new Date(a.startedAt).getTime() : Number.MAX_SAFE_INTEGER;
      const sb = b.startedAt ? new Date(b.startedAt).getTime() : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      const px = (nodePos.get(a.taskKey)?.x ?? 0) - (nodePos.get(b.taskKey)?.x ?? 0);
      if (px !== 0) return px;
      return (nodePos.get(a.taskKey)?.y ?? 0) - (nodePos.get(b.taskKey)?.y ?? 0);
    });
  }, [exec]);

  const selectedTask = useMemo(() => {
    if (!exec) return null;
    if (selectedTaskId) {
      return exec.taskRuns.find((t) => t.id === selectedTaskId) ?? exec.taskRuns[0] ?? null;
    }
    return (
      orderedTasks.find((t) => t.status === "RUNNING" || t.status === "RETRYING" || t.status === "DEAD_LETTER") ??
      orderedTasks[0] ??
      null
    );
  }, [exec, orderedTasks, selectedTaskId]);

  const dagNodes = useMemo(() => {
    if (!exec) return [];
    const byKey = new Map(exec.taskRuns.map((t) => [t.taskKey, t]));
    if (exec.workflowVersion?.nodes.length) {
      return exec.workflowVersion.nodes.map((n) => {
        const tr = byKey.get(n.nodeKey);
        const latestAttempt = tr?.attempts[tr.attempts.length - 1];
        return {
          id: n.id,
          nodeKey: n.nodeKey,
          label: n.label,
          handler: n.handler,
          positionX: n.positionX,
          positionY: n.positionY,
          status: tr?.status,
          workerCode: latestAttempt?.worker?.workerCode ?? null,
          attemptCount: tr?.attemptCount,
        };
      });
    }
    return exec.taskRuns.map((tr, i) => ({
      id: tr.id,
      nodeKey: tr.taskKey,
      label: tr.label,
      handler: tr.handler,
      positionX: 80 + i * 260,
      positionY: 120,
      status: tr.status,
      workerCode: tr.attempts[tr.attempts.length - 1]?.worker?.workerCode ?? null,
      attemptCount: tr.attemptCount,
    }));
  }, [exec]);

  if (isLoading) {
    return <div className="surface-panel p-6">Loading execution state…</div>;
  }
  if (error || !exec) {
    return (
      <div className="surface-panel p-6" style={{ color: "var(--err-fg)" }}>
        {(error as Error)?.message ?? "Execution not found"}
      </div>
    );
  }

  const canRerun = exec.taskRuns.some(
    (t) => t.status === "FAILED" || t.status === "DEAD_LETTER" || t.status === "CANCELLED",
  );
  const canCancel = exec.status === "PENDING" || exec.status === "RUNNING" || exec.status === "RETRYING";

  return (
    <div className="space-y-4">
      <div className="surface-panel flex flex-wrap items-start justify-between gap-4 p-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono-num text-[18px] font-semibold">{exec.executionCode}</h1>
            <StatusBadge status={exec.status} />
          </div>
          <div className="font-mono-num mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
            <span>
              {exec.workflow ? (
                <Link to={`/workflows/${exec.workflow.id}`} className="hover:underline" style={{ color: "var(--active-fg)" }}>
                  {exec.workflow.slug} v{exec.workflowVersion?.versionNumber ?? 1}
                </Link>
              ) : (
                exec.job?.slug ?? "standalone"
              )}
            </span>
            <span>trigger: {exec.triggerSource}</span>
            <span>started: {formatTimestamp(exec.startedAt ?? exec.createdAt)}</span>
            <span>duration: {formatDuration(exec.durationMs)}</span>
          </div>
        </div>

        {canControl && (
          <div className="flex gap-2">
            {canCancel && (
              <button
                type="button"
                disabled={cancelMut.isPending}
                onClick={() => cancelMut.mutate()}
                className="dojs-btn dojs-btn-danger"
              >
                <StopCircle size={14} aria-hidden="true" />
                <span>Cancel run</span>
              </button>
            )}
            {canRerun && (
              <button
                type="button"
                disabled={rerunMut.isPending}
                onClick={() => rerunMut.mutate()}
                className="dojs-btn dojs-btn-primary"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Re-run failed</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* View Switcher */}
      <div className="flex gap-1 border-b" style={{ borderColor: "var(--border-subtle)" }}>
        {[
          { key: "overview", label: "Graph & Gantt waterfall" },
          { key: "tasks", label: `Task ledger (${exec.taskRuns.length})` },
          { key: "logs", label: `Execution logs (${exec.logs.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key as "overview" | "tasks" | "logs")}
            className="border-b-2 px-3.5 py-2 text-[13px] font-medium"
            style={{
              borderColor: activeTab === t.key ? "var(--accent-primary)" : "transparent",
              color: activeTab === t.key ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div className="space-y-4">
          <DagViewer
            nodes={dagNodes}
            edges={exec.workflowVersion?.dependencies ?? []}
            selectedNodeKey={selectedTask?.taskKey}
            onSelectNodeKey={(nk) => {
              const found = exec.taskRuns.find((t) => t.taskKey === nk);
              if (found) setSelectedTaskId(found.id);
            }}
            height={300}
          />

          <GanttTimeline
            executionStartedAt={exec.startedAt ?? exec.createdAt}
            tasks={orderedTasks}
            selectedTaskId={selectedTask?.id}
            onSelectTask={(tid) => setSelectedTaskId(tid)}
          />

          {selectedTask && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              {/* Selected Task Attempts & Leases */}
              <div className="surface-panel p-4 xl:col-span-6">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-mono-num text-[14px] font-semibold">
                    Task inspector: {selectedTask.taskKey}
                  </h2>
                  <StatusBadge status={selectedTask.status} />
                </div>

                {selectedTask.lastErrorMessage && (
                  <div
                    className="font-mono-num mb-3 rounded p-2.5 text-[12px]"
                    style={{
                      backgroundColor: "var(--err-bg)",
                      border: "1px solid var(--err-border)",
                      color: "var(--err-fg)",
                    }}
                  >
                    [{selectedTask.lastErrorClass ?? "ERROR"}] {selectedTask.lastErrorMessage}
                  </div>
                )}

                <h3 className="mb-1.5 text-[12.5px] font-medium" style={{ color: "var(--text-secondary)" }}>
                  Execution attempts & fencing leases
                </h3>
                <div className="table-scroll-region">
                  <table className="dojs-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Worker</th>
                        <th>Fence token</th>
                        <th>Status</th>
                        <th>Duration</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTask.attempts.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ color: "var(--text-muted)" }}>
                            No claim attempts recorded yet
                          </td>
                        </tr>
                      ) : (
                        selectedTask.attempts.map((a) => (
                          <tr key={a.id}>
                            <td className="font-mono-num">{a.attemptNumber}</td>
                            <td className="font-mono-num">{a.worker?.workerCode ?? "--"}</td>
                            <td className="font-mono-num">{a.fencingToken}</td>
                            <td>
                              <StatusBadge status={a.status} />
                            </td>
                            <td className="font-mono-num">{formatDuration(a.durationMs)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[12px] font-medium" style={{ color: "var(--text-muted)" }}>
                      Input payload
                    </div>
                    <pre
                      className="font-mono-num max-h-40 overflow-auto rounded p-2.5 text-[11.5px]"
                      style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
                    >
                      {prettyJson(selectedTask.inputPayloadJson)}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 text-[12px] font-medium" style={{ color: "var(--text-muted)" }}>
                      Output payload
                    </div>
                    <pre
                      className="font-mono-num max-h-40 overflow-auto rounded p-2.5 text-[11.5px]"
                      style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
                    >
                      {prettyJson(selectedTask.outputPayloadJson)}
                    </pre>
                  </div>
                </div>
              </div>

              {/* Scoped Task Logs */}
              <div className="surface-panel flex flex-col p-4 xl:col-span-6">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[14px] font-semibold">Live execution log stream</h2>
                  <button
                    type="button"
                    onClick={() => setSelectedTaskId(null)}
                    className="font-mono-num text-[12px] hover:underline"
                    style={{ color: "var(--active-fg)" }}
                  >
                    Showing {exec.logs.length} run events
                  </button>
                </div>
                <div
                  className="font-mono-num flex-1 space-y-1 overflow-auto rounded p-3 text-[12px]"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    border: "1px solid var(--border-subtle)",
                    maxHeight: 340,
                  }}
                >
                  {exec.logs.length === 0 ? (
                    <div style={{ color: "var(--text-muted)" }}>Waiting for log events…</div>
                  ) : (
                    exec.logs.map((l) => (
                      <div key={l.id} className="leading-relaxed">
                        <span style={{ color: "var(--text-muted)" }}>{formatTimestamp(l.timestamp)} </span>
                        <span
                          style={{
                            color:
                              l.level === "ERROR"
                                ? "var(--err-fg)"
                                : l.level === "WARN"
                                  ? "var(--warn-fg)"
                                  : "var(--ok-fg)",
                          }}
                        >
                          {l.level.padEnd(5)}{" "}
                        </span>
                        {l.worker?.workerCode && (
                          <span style={{ color: "var(--active-fg)" }}>[{l.worker.workerCode}] </span>
                        )}
                        <span>{l.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === "tasks" && (
        <div className="surface-panel table-scroll-region">
          <table className="dojs-table">
            <thead>
              <tr>
                <th>Task key</th>
                <th>Handler</th>
                <th>Queue</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Fence token</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {exec.taskRuns.map((t) => (
                <tr key={t.id}>
                  <td className="font-mono-num font-medium">
                    <Link to={`/tasks/${t.id}`} style={{ color: "var(--active-fg)" }} className="hover:underline">
                      {t.taskKey}
                    </Link>
                  </td>
                  <td className="font-mono-num">{t.handler}</td>
                  <td className="font-mono-num">{t.queueName}</td>
                  <td>
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="font-mono-num">
                    {t.attemptCount}/{t.maxAttempts}
                  </td>
                  <td className="font-mono-num">{t.fencingToken}</td>
                  <td className="font-mono-num">{formatDuration(t.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === "logs" && (
        <div
          className="surface-panel font-mono-num space-y-1.5 overflow-auto p-4 text-[12.5px]"
          style={{ maxHeight: 560 }}
        >
          {exec.logs.map((l) => (
            <div key={l.id}>
              <span style={{ color: "var(--text-muted)" }}>{formatTimestamp(l.timestamp)} </span>
              <span
                style={{
                  color:
                    l.level === "ERROR"
                      ? "var(--err-fg)"
                      : l.level === "WARN"
                        ? "var(--warn-fg)"
                        : "var(--ok-fg)",
                }}
              >
                {l.level.padEnd(5)}{" "}
              </span>
              <span style={{ color: "var(--text-secondary)" }}>[{l.eventType}] </span>
              <span>{l.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
