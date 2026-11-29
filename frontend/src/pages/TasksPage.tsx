import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { HANDLER_CATALOG } from "@dojs/shared";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp } from "../lib/format";

interface TaskRunRow {
  id: string;
  taskKey: string;
  label: string;
  handler: string;
  queueName: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  fencingToken: number;
  durationMs: number | null;
  createdAt: string;
  workflowExecution: {
    id: string;
    executionCode: string;
    workflow?: { name: string } | null;
  };
  attempts: Array<{ worker?: { workerCode: string } | null }>;
}

export function TasksPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"runs" | "handlers">("runs");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["tasks", { statusFilter, search }],
    queryFn: () => {
      const qs = new URLSearchParams({
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(search ? { search } : {}),
        limit: "50",
      });
      return apiRequest<{ taskRuns: TaskRunRow[] }>(`/tasks?${qs.toString()}`);
    },
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[19px] font-semibold">Tasks</h1>
        <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
          Active and historical task execution attempts alongside registered runtime handlers
        </p>
      </div>

      <div className="flex gap-2 border-b" style={{ borderColor: "var(--border-subtle)" }}>
        {[
          { key: "runs", label: "Task runs" },
          { key: "handlers", label: `Registered handlers (${HANDLER_CATALOG.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as "runs" | "handlers")}
            className="border-b-2 px-3 py-2 text-[13px] font-medium"
            style={{
              borderColor: tab === t.key ? "var(--accent-primary)" : "transparent",
              color: tab === t.key ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "runs" ? (
        <>
          <div className="flex flex-wrap gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search task key or handler"
              aria-label="Search task runs"
              className="dojs-input min-w-[240px]"
            />
            <select
              aria-label="Filter task status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="dojs-input"
            >
              <option value="">All statuses</option>
              {["PENDING", "READY", "RUNNING", "RETRYING", "SUCCEEDED", "DEAD_LETTER", "FAILED", "SKIPPED"].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <DataTable
            caption="Task runs"
            loading={isLoading}
            error={error ? (error as Error).message : null}
            rows={data?.data.taskRuns ?? []}
            rowKey={(t) => t.id}
            onRowClick={(t) => navigate(`/tasks/${t.id}`)}
            columns={[
              {
                key: "key",
                header: "Task key",
                sortValue: (t) => t.taskKey,
                render: (t) => <span className="font-mono-num font-medium" style={{ color: "var(--active-fg)" }}>{t.taskKey}</span>,
              },
              {
                key: "run",
                header: "Execution",
                render: (t) => <span className="font-mono-num text-[12px]">{t.workflowExecution.executionCode}</span>,
              },
              { key: "handler", header: "Handler", render: (t) => <span className="font-mono-num">{t.handler}</span> },
              { key: "status", header: "Status", render: (t) => <StatusBadge status={t.status} /> },
              {
                key: "worker",
                header: "Worker",
                render: (t) => (
                  <span className="font-mono-num text-[12px]">
                    {t.attempts[0]?.worker?.workerCode ?? "--"}
                  </span>
                ),
              },
              {
                key: "attempts",
                header: "Attempts",
                render: (t) => <span className="font-mono-num">{t.attemptCount}/{t.maxAttempts}</span>,
              },
              {
                key: "fence",
                header: "Fence",
                align: "right",
                render: (t) => <span className="font-mono-num">{t.fencingToken}</span>,
              },
              {
                key: "duration",
                header: "Duration",
                align: "right",
                render: (t) => <span className="font-mono-num">{formatDuration(t.durationMs)}</span>,
              },
              {
                key: "created",
                header: "Created",
                render: (t) => <span className="font-mono-num text-[12px]">{formatTimestamp(t.createdAt)}</span>,
              },
            ]}
          />
        </>
      ) : (
        <DataTable
          caption="Registered worker handlers"
          rows={[...HANDLER_CATALOG]}
          rowKey={(h) => h.key}
          columns={[
            { key: "key", header: "Handler key", render: (h) => <span className="font-mono-num font-medium">{h.key}</span> },
            { key: "label", header: "Name", render: (h) => <span>{h.label}</span> },
            { key: "queue", header: "Default queue", render: (h) => <span className="font-mono-num">{h.defaultQueue}</span> },
            { key: "timeout", header: "Timeout", render: (h) => <span className="font-mono-num">{formatDuration(h.defaultTimeoutMs)}</span> },
            { key: "desc", header: "Capabilities", render: (h) => <span style={{ color: "var(--text-secondary)" }}>{h.description}</span> },
          ]}
        />
      )}
    </div>
  );
}
