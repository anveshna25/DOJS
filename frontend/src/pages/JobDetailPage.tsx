import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp, prettyJson } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface JobDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  handler: string;
  queueName: string;
  priority: number;
  status: string;
  timeoutMs: number;
  leaseDurationMs: number;
  payloadJson: unknown;
  retryPolicyJson: unknown;
  executions: Array<{
    id: string;
    executionCode: string;
    status: string;
    triggerSource: string;
    createdAt: string;
    durationMs: number | null;
  }>;
}

export function JobDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = useAuthStore((s) => s.can("jobs:write"));
  const canTrigger = useAuthStore((s) => s.can("jobs:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const { data, isLoading, error } = useQuery({
    queryKey: ["job", id],
    queryFn: () => apiRequest<JobDetail>(`/jobs/${id}`),
  });

  const runMut = useMutation({
    mutationFn: () =>
      apiRequest<{ id: string; executionCode: string }>(`/jobs/${id}/run`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (res) => {
      pushToast({ tone: "success", title: `Queued ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
  });

  const toggleStatusMut = useMutation({
    mutationFn: (nextStatus: "ACTIVE" | "PAUSED") =>
      apiRequest(`/jobs/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["job", id] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
  });

  if (isLoading) return <div className="surface-panel p-6">Loading job…</div>;
  if (error || !data) {
    return (
      <div className="surface-panel p-6" style={{ color: "var(--err-fg)" }}>
        {(error as Error)?.message ?? "Job not found"}
      </div>
    );
  }

  const job = data.data;

  return (
    <div className="space-y-5">
      <div className="surface-panel flex flex-wrap items-start justify-between gap-4 p-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[19px] font-semibold">{job.name}</h1>
            <StatusBadge status={job.status} />
          </div>
          <p className="mt-1 text-[13px]" style={{ color: "var(--text-secondary)" }}>
            {job.description ?? "Standalone job definition"}
          </p>
          <div className="font-mono-num mt-2 text-[12px]" style={{ color: "var(--text-muted)" }}>
            slug: {job.slug} | handler: {job.handler} | queue: {job.queueName} | priority: {job.priority}
          </div>
        </div>

        <div className="flex gap-2">
          {canWrite && (
            <button
              type="button"
              onClick={() => toggleStatusMut.mutate(job.status === "ACTIVE" ? "PAUSED" : "ACTIVE")}
              className="dojs-btn"
            >
              <Pause size={14} aria-hidden="true" />
              <span>{job.status === "ACTIVE" ? "Pause" : "Activate"}</span>
            </button>
          )}
          {canTrigger && (
            <button type="button" onClick={() => runMut.mutate()} className="dojs-btn dojs-btn-primary">
              <Play size={14} aria-hidden="true" />
              <span>Run now</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="surface-panel p-4">
          <h2 className="mb-2 text-[14px] font-semibold">Payload template</h2>
          <pre
            className="font-mono-num overflow-auto rounded p-3 text-[12px]"
            style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
          >
            {prettyJson(job.payloadJson)}
          </pre>
        </div>

        <div className="surface-panel p-4">
          <h2 className="mb-2 text-[14px] font-semibold">Retry & lease policy</h2>
          <pre
            className="font-mono-num overflow-auto rounded p-3 text-[12px]"
            style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
          >
            {prettyJson({
              ...(job.retryPolicyJson as Record<string, unknown>),
              timeoutMs: job.timeoutMs,
              leaseDurationMs: job.leaseDurationMs,
            })}
          </pre>
        </div>
      </div>

      <section className="space-y-2">
        <h2 className="text-[14px] font-semibold">Execution history</h2>
        <DataTable
          caption="Job execution history"
          rows={job.executions}
          rowKey={(e) => e.id}
          onRowClick={(e) => navigate(`/executions/${e.id}`)}
          columns={[
            {
              key: "code",
              header: "Run ID",
              render: (e) => <span className="font-mono-num" style={{ color: "var(--active-fg)" }}>{e.executionCode}</span>,
            },
            { key: "status", header: "Status", render: (e) => <StatusBadge status={e.status} /> },
            { key: "trigger", header: "Trigger", render: (e) => <span className="font-mono-num text-[12px]">{e.triggerSource}</span> },
            {
              key: "created",
              header: "Created",
              render: (e) => <span className="font-mono-num text-[12px]">{formatTimestamp(e.createdAt)}</span>,
            },
            {
              key: "dur",
              header: "Duration",
              align: "right",
              render: (e) => <span className="font-mono-num">{formatDuration(e.durationMs)}</span>,
            },
          ]}
        />
      </section>
    </div>
  );
}
