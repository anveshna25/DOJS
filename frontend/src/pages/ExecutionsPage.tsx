import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Search } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface ExecutionRow {
  id: string;
  executionCode: string;
  status: string;
  triggerSource: string;
  startedAt: string | null;
  createdAt: string;
  durationMs: number | null;
  workflow?: { id: string; name: string; slug: string } | null;
  workflowVersion?: { versionNumber: number } | null;
  job?: { id: string; name: string; slug: string } | null;
  taskRuns: Array<{ id: string; taskKey: string; status: string }>;
}

const STATUS_TABS = ["ALL", "RUNNING", "RETRYING", "PENDING", "FAILED", "DEAD_LETTER", "COMPLETED", "CANCELLED"];

export function ExecutionsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canTrigger = useAuthStore((s) => s.can("workflows:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const status = searchParams.get("status") ?? "ALL";
  const search = searchParams.get("search") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1));

  const [triggerOpen, setTriggerOpen] = useState(false);
  const [selectedWfId, setSelectedWfId] = useState("");
  const [payloadText, setPayloadText] = useState('{\n  "period": "2026-11"\n}');

  const { data, isLoading, error } = useQuery({
    queryKey: ["executions", { status, search, page }],
    queryFn: () => {
      const qs = new URLSearchParams({
        status,
        page: String(page),
        limit: "20",
        ...(search ? { search } : {}),
      });
      return apiRequest<ExecutionRow[]>(`/executions?${qs.toString()}`);
    },
  });

  const { data: wfRes } = useQuery({
    queryKey: ["workflows"],
    queryFn: () => apiRequest<Array<{ id: string; name: string; slug: string }>>("/workflows"),
    enabled: triggerOpen,
  });

  const triggerMutation = useMutation({
    mutationFn: async () => {
      const wfId = selectedWfId || wfRes?.data[0]?.id;
      if (!wfId) throw new Error("No workflow selected");
      const inputPayload = payloadText.trim() ? JSON.parse(payloadText) : {};
      return apiRequest<{ id: string; executionCode: string }>(`/workflows/${wfId}/trigger`, {
        method: "POST",
        body: JSON.stringify({ inputPayload }),
      });
    },
    onSuccess: (res) => {
      setTriggerOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["executions"] });
      pushToast({ tone: "success", title: `Started ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
  });

  const meta = (data?.meta ?? {}) as { total?: number; statusCounts?: Record<string, number> };
  const total = meta.total ?? 0;
  const statusCounts = meta.statusCounts ?? {};

  const updateParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Executions history</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Inspect workflow DAG progress, standalone job runs, retry waves, and live logs
          </p>
        </div>
        {canTrigger && (
          <button type="button" onClick={() => setTriggerOpen(true)} className="dojs-btn dojs-btn-primary">
            <Play size={14} aria-hidden="true" />
            <span>Trigger run</span>
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div
        className="flex flex-wrap gap-1 border-b"
        style={{ borderColor: "var(--border-subtle)" }}
        role="tablist"
        aria-label="Filter executions by status"
      >
        {STATUS_TABS.map((tab) => {
          const active = status === tab;
          const count =
            tab === "ALL"
              ? Object.values(statusCounts).reduce((a, b) => a + b, 0)
              : (statusCounts[tab] ?? 0);
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => updateParam({ status: tab, page: "1" })}
              className="font-mono-num border-b-2 px-3 py-2 text-[12.5px] font-medium transition-colors"
              style={{
                borderColor: active ? "var(--accent-primary)" : "transparent",
                color: active ? "var(--text-primary)" : "var(--text-muted)",
              }}
            >
              {tab === "ALL" ? "All" : tab.replace("_", " ").toLowerCase()} ({count})
            </button>
          );
        })}
      </div>

      {/* Search Bar */}
      <div className="flex items-center gap-3">
        <div className="relative max-w-md flex-1">
          <Search
            size={14}
            aria-hidden="true"
            className="pointer-events-none absolute top-2.5 left-3"
            style={{ color: "var(--text-muted)" }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => updateParam({ search: e.target.value, page: "1" })}
            placeholder="Filter by run ID, workflow slug, or job name"
            aria-label="Filter executions"
            className="dojs-input w-full pl-9"
          />
        </div>
      </div>

      <DataTable
        caption="Executions list"
        loading={isLoading}
        error={error ? (error as Error).message : null}
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/executions/${r.id}`)}
        emptyTitle="No matching executions"
        emptyDescription="No execution records matched the active filters."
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
            header: "Target",
            sortValue: (r) => r.workflow?.name ?? r.job?.name ?? "",
            render: (r) => (
              <div>
                <span>{r.workflow?.name ?? r.job?.name ?? "Unknown"}</span>
                {r.workflowVersion && (
                  <span className="font-mono-num ml-1.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                    v{r.workflowVersion.versionNumber}
                  </span>
                )}
              </div>
            ),
          },
          {
            key: "status",
            header: "Status",
            sortValue: (r) => r.status,
            render: (r) => <StatusBadge status={r.status} />,
          },
          {
            key: "tasks",
            header: "Tasks",
            render: (r) => (
              <div className="flex items-center gap-1">
                {r.taskRuns.map((t) => (
                  <span
                    key={t.id}
                    title={`${t.taskKey}: ${t.status}`}
                    className="inline-block h-2.5 w-2.5 rounded-xs"
                    style={{
                      backgroundColor:
                        t.status === "SUCCEEDED"
                          ? "var(--ok-fg)"
                          : t.status === "RUNNING"
                            ? "var(--active-fg)"
                            : t.status === "RETRYING"
                              ? "var(--warn-fg)"
                              : t.status === "FAILED" || t.status === "DEAD_LETTER"
                                ? "var(--err-fg)"
                                : "var(--border-strong)",
                    }}
                  />
                ))}
                <span className="font-mono-num ml-1.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                  {r.taskRuns.filter((t) => t.status === "SUCCEEDED").length}/{r.taskRuns.length}
                </span>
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
            key: "created",
            header: "Started",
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
            render: (r) => <span className="font-mono-num text-[12px]">{formatDuration(r.durationMs)}</span>,
          },
        ]}
      />

      {total > 20 && (
        <div className="font-mono-num flex items-center justify-between text-[12px]" style={{ color: "var(--text-muted)" }}>
          <span>Page {page} of {Math.ceil(total / 20)} ({total} total)</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => updateParam({ page: String(page - 1) })}
              className="dojs-btn"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page * 20 >= total}
              onClick={() => updateParam({ page: String(page + 1) })}
              className="dojs-btn"
            >
              Next
            </button>
          </div>
        </div>
      )}

      <ModalDialog open={triggerOpen} onClose={() => setTriggerOpen(false)} title="Trigger workflow">
        <div className="space-y-4">
          <div>
            <label htmlFor="exec-wf" className="mb-1 block text-[13px] font-medium">
              Workflow
            </label>
            <select
              id="exec-wf"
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
            <label htmlFor="exec-payload" className="mb-1 block text-[13px] font-medium">
              Input payload JSON
            </label>
            <textarea
              id="exec-payload"
              rows={5}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              className="dojs-input font-mono-num w-full text-[12.5px]"
            />
          </div>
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
              Launch run
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
