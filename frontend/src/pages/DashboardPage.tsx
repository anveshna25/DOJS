import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  GitBranch,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface OverviewData {
  workersOnline: number;
  workersTotal: number;
  dlqUnresolved: number;
  successRate24h: number;
}

interface ExecutionSummary {
  id: string;
  executionCode: string;
  status: string;
  startedAt: string | null;
  createdAt: string;
  durationMs: number | null;
  workflow?: { id: string; name: string; slug: string } | null;
  job?: { id: string; name: string; slug: string } | null;
  taskRuns: Array<{ id: string; taskKey: string; status: string }>;
}

interface WorkflowOption {
  id: string;
  name: string;
  slug: string;
}

interface WorkerSummary {
  id: string;
  workerCode: string;
  status: string;
  maxConcurrency: number;
  activeSlots?: number;
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canTrigger = useAuthStore((s) => s.can("workflows:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const { data: overviewRes, refetch: refetchOverview } = useQuery({
    queryKey: ["analytics", "overview"],
    queryFn: () => apiRequest<OverviewData>("/analytics/overview"),
    refetchInterval: 8000,
  });

  const { data: runsRes, isLoading: runsLoading } = useQuery({
    queryKey: ["executions", "recent"],
    queryFn: () => apiRequest<ExecutionSummary[]>("/executions?limit=6"),
    refetchInterval: 5000,
  });

  const { data: wfRes } = useQuery({
    queryKey: ["workflows", "options"],
    queryFn: () => apiRequest<WorkflowOption[]>("/workflows"),
  });

  const { data: workersRes } = useQuery({
    queryKey: ["workers", "fleet"],
    queryFn: () => apiRequest<WorkerSummary[]>("/workers"),
    refetchInterval: 8000,
  });

  const triggerMutation = useMutation({
    mutationFn: (wfId: string) =>
      apiRequest<{ id: string; executionCode: string }>(`/workflows/${wfId}/trigger`, {
        method: "POST",
        body: JSON.stringify({ inputPayload: { period: "2026-11" } }),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["executions"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      pushToast({ tone: "success", title: `Started ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
    onError: (err) => pushToast({ tone: "error", title: (err as Error).message }),
  });

  const ov = overviewRes?.data;
  const runs = runsRes?.data ?? [];
  const workflows = wfRes?.data ?? [];
  const workers = workersRes?.data ?? [];
  const monthlyReportWf = workflows.find((w) => w.slug === "monthly-report-generation") ?? workflows[0];

  return (
    <div className="w-full space-y-6 py-1">
      {/* Friendly Welcome Banner */}
      <section className="surface-panel p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[12px] font-medium" style={{ color: "var(--accent)" }}>
              <Sparkles size={14} aria-hidden="true" />
              <span>Welcome to DOJS</span>
            </div>
            <h1 className="text-[22px] font-semibold tracking-tight">
              Run workflows and watch your tasks finish in real time
            </h1>
            <p className="text-[13.5px]" style={{ color: "var(--text-secondary)" }}>
              {ov?.workersOnline ?? 0} of {ov?.workersTotal ?? 0} workers are ready ·{" "}
              {ov?.successRate24h ?? 100}% success rate today
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canTrigger && monthlyReportWf && (
              <button
                type="button"
                disabled={triggerMutation.isPending}
                onClick={() => triggerMutation.mutate(monthlyReportWf.id)}
                className="dojs-btn dojs-btn-primary px-4 py-2 text-[13px]"
              >
                <Play size={14} aria-hidden="true" />
                <span>{triggerMutation.isPending ? "Starting..." : "Run Monthly Report"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate("/workflows/new")}
              className="dojs-btn px-3.5 py-2 text-[13px]"
            >
              <Plus size={14} aria-hidden="true" />
              <span>Create Workflow</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void refetchOverview();
                void queryClient.invalidateQueries({ queryKey: ["executions"] });
                void queryClient.invalidateQueries({ queryKey: ["workers"] });
              }}
              className="dojs-btn py-2 px-2.5"
              aria-label="Refresh"
            >
              <RefreshCw size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* Clean 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Recent Runs */}
        <section aria-label="Recent runs" className="surface-panel p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">Recent Runs</h2>
            <Link to="/executions" className="inline-flex items-center gap-1 text-[12.5px] font-medium hover:underline" style={{ color: "var(--accent)" }}>
              <span>View all</span>
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>

          {runsLoading ? (
            <div className="py-8 text-center text-[13px]" style={{ color: "var(--text-muted)" }}>
              Loading recent runs...
            </div>
          ) : runs.length === 0 ? (
            <div className="py-8 text-center text-[13px]" style={{ color: "var(--text-muted)" }}>
              No runs yet. Click <strong>Run Monthly Report</strong> above to try one!
            </div>
          ) : (
            <div className="space-y-2.5">
              {runs.map((r) => {
                const done = r.taskRuns.filter((t) => t.status === "SUCCEEDED").length;
                return (
                  <div
                    key={r.id}
                    className="surface-raised flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {r.status === "COMPLETED" ? (
                          <CheckCircle2 size={15} style={{ color: "var(--ok-fg)" }} aria-hidden="true" />
                        ) : r.status === "FAILED" || r.status === "DEAD_LETTER" ? (
                          <XCircle size={15} style={{ color: "var(--err-fg)" }} aria-hidden="true" />
                        ) : (
                          <Clock size={15} style={{ color: "var(--warn-fg)" }} aria-hidden="true" />
                        )}
                        <span className="truncate text-[13.5px] font-medium">
                          {r.workflow?.name ?? r.job?.name ?? "Standalone Run"}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]" style={{ color: "var(--text-muted)" }}>
                        <span className="font-mono-num whitespace-nowrap">{r.executionCode}</span>
                        <span>·</span>
                        <span className="whitespace-nowrap">{done}/{r.taskRuns.length} steps</span>
                        <span>·</span>
                        <span className="whitespace-nowrap">{formatDuration(r.durationMs)}</span>
                        <span>·</span>
                        <span className="whitespace-nowrap">{formatTimestamp(r.startedAt ?? r.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <StatusBadge status={r.status} />
                      <button
                        type="button"
                        onClick={() => navigate(`/executions/${r.id}`)}
                        className="dojs-btn text-[12px] py-1 px-2.5"
                      >
                        View
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Your Workflows & Workers */}
        <div className="space-y-5 lg:col-span-5">
          <section aria-label="Your workflows" className="surface-panel p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GitBranch size={15} style={{ color: "var(--accent)" }} aria-hidden="true" />
                <h2 className="text-[15px] font-semibold">Your Workflows</h2>
              </div>
              <Link to="/workflows" className="text-[12.5px] font-medium hover:underline" style={{ color: "var(--accent)" }}>
                All
              </Link>
            </div>
            <div className="space-y-2.5">
              {workflows.slice(0, 4).map((wf) => (
                <div key={wf.id} className="surface-raised flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <Link to={`/workflows/${wf.id}`} className="block truncate text-[13.5px] font-medium hover:underline">
                      {wf.name}
                    </Link>
                    <div className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                      {wf.slug}
                    </div>
                  </div>
                  {canTrigger && (
                    <button
                      type="button"
                      disabled={triggerMutation.isPending}
                      onClick={() => triggerMutation.mutate(wf.id)}
                      className="dojs-btn dojs-btn-primary text-[12px] py-1 px-2.5"
                    >
                      <Play size={12} aria-hidden="true" />
                      <span>Run</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-4 pt-3" style={{ borderTop: "1px solid var(--border-subtle)" }}>
              <button
                type="button"
                onClick={() => navigate("/workflows/new")}
                className="dojs-btn dojs-btn-primary w-full py-2 text-[13px]"
              >
                <Plus size={14} aria-hidden="true" />
                <span>New workflow</span>
              </button>
            </div>
          </section>

          <section aria-label="Workers" className="surface-panel p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu size={15} style={{ color: "var(--ok-fg)" }} aria-hidden="true" />
                <h2 className="text-[15px] font-semibold">Workers</h2>
              </div>
              <Link to="/workers" className="text-[12.5px] font-medium hover:underline" style={{ color: "var(--accent)" }}>
                Manage
              </Link>
            </div>
            <div className="space-y-2">
              {workers.map((w) => (
                <Link
                  key={w.id}
                  to={`/workers/${w.id}`}
                  className="surface-raised flex items-center justify-between px-3.5 py-2 transition-colors hover:opacity-90"
                >
                  <span className="font-mono-num text-[13px] font-medium">{w.workerCode}</span>
                  <StatusBadge status={w.status} />
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
