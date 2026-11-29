import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp, prettyJson } from "../lib/format";

interface TaskInspectorResponse {
  kind: "taskRun";
  taskRun: {
    id: string;
    taskKey: string;
    label: string;
    handler: string;
    queueName: string;
    status: string;
    attemptCount: number;
    maxAttempts: number;
    fencingToken: number;
    idempotencyKey: string | null;
    lastErrorClass: string | null;
    lastErrorMessage: string | null;
    inputPayloadJson: unknown;
    outputPayloadJson: unknown;
    durationMs: number | null;
    workflowExecution: { id: string; executionCode: string };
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
    logs: Array<{
      id: string;
      level: string;
      eventType: string;
      message: string;
      timestamp: string;
    }>;
  };
}

export function TaskDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error } = useQuery({
    queryKey: ["task", id],
    queryFn: () => apiRequest<TaskInspectorResponse>(`/tasks/${id}`),
    refetchInterval: 3000,
  });

  if (isLoading) return <div className="surface-panel p-6">Loading task details…</div>;
  if (error || !data?.data.taskRun) {
    return (
      <div className="surface-panel p-6" style={{ color: "var(--err-fg)" }}>
        {(error as Error)?.message ?? "Task run not found"}
      </div>
    );
  }

  const tr = data.data.taskRun;

  return (
    <div className="space-y-5">
      <div className="surface-panel p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-mono-num text-[18px] font-semibold">{tr.taskKey}</h1>
          <StatusBadge status={tr.status} />
        </div>
        <div className="font-mono-num mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
          <span>
            execution:{" "}
            <Link to={`/executions/${tr.workflowExecution.id}`} className="hover:underline" style={{ color: "var(--active-fg)" }}>
              {tr.workflowExecution.executionCode}
            </Link>
          </span>
          <span>handler: {tr.handler}</span>
          <span>queue: {tr.queueName}</span>
          <span>attempts: {tr.attemptCount}/{tr.maxAttempts}</span>
          <span>fence token: {tr.fencingToken}</span>
          <span>duration: {formatDuration(tr.durationMs)}</span>
        </div>
        {tr.lastErrorMessage && (
          <div
            className="font-mono-num mt-3 rounded p-2.5 text-[12px]"
            style={{ backgroundColor: "var(--err-bg)", border: "1px solid var(--err-border)", color: "var(--err-fg)" }}
          >
            [{tr.lastErrorClass ?? "ERROR"}] {tr.lastErrorMessage}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="surface-panel p-4">
          <h2 className="mb-3 text-[14px] font-semibold">Execution attempts</h2>
          <table className="dojs-table">
            <thead>
              <tr>
                <th>Attempt</th>
                <th>Worker</th>
                <th>Fence</th>
                <th>Status</th>
                <th>Duration</th>
              </tr>
            </thead>
            <tbody>
              {tr.attempts.map((a) => (
                <tr key={a.id}>
                  <td className="font-mono-num">#{a.attemptNumber}</td>
                  <td className="font-mono-num">{a.worker?.workerCode ?? "--"}</td>
                  <td className="font-mono-num">{a.fencingToken}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="font-mono-num">{formatDuration(a.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="surface-panel p-4">
          <h2 className="mb-3 text-[14px] font-semibold">Distributed lease history</h2>
          <table className="dojs-table">
            <thead>
              <tr>
                <th>Fence</th>
                <th>Worker</th>
                <th>State</th>
                <th>Acquired</th>
                <th>Expires</th>
              </tr>
            </thead>
            <tbody>
              {tr.leases.map((l) => (
                <tr key={l.id}>
                  <td className="font-mono-num">{l.fencingToken}</td>
                  <td className="font-mono-num">{l.worker?.workerCode ?? "--"}</td>
                  <td><StatusBadge status={l.status} /></td>
                  <td className="font-mono-num text-[12px]">{formatTimestamp(l.acquiredAt)}</td>
                  <td className="font-mono-num text-[12px]">{formatTimestamp(l.expiresAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="surface-panel p-4">
          <h2 className="mb-2 text-[14px] font-semibold">Input payload</h2>
          <pre
            className="font-mono-num max-h-56 overflow-auto rounded p-3 text-[12px]"
            style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
          >
            {prettyJson(tr.inputPayloadJson)}
          </pre>
        </section>
        <section className="surface-panel p-4">
          <h2 className="mb-2 text-[14px] font-semibold">Output payload</h2>
          <pre
            className="font-mono-num max-h-56 overflow-auto rounded p-3 text-[12px]"
            style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
          >
            {prettyJson(tr.outputPayloadJson)}
          </pre>
        </section>
      </div>

      <section className="surface-panel p-4">
        <h2 className="mb-2 text-[14px] font-semibold">Task log lines</h2>
        <div
          className="font-mono-num max-h-64 space-y-1 overflow-auto rounded p-3 text-[12px]"
          style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
        >
          {tr.logs.map((l) => (
            <div key={l.id}>
              <span style={{ color: "var(--text-muted)" }}>{formatTimestamp(l.timestamp)} </span>
              <span style={{ color: l.level === "ERROR" ? "var(--err-fg)" : "var(--ok-fg)" }}>{l.level} </span>
              <span>{l.message}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
