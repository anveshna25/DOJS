import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Trash2 } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatTimestamp, prettyJson } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface DlqRow {
  id: string;
  taskRunId: string;
  handler: string;
  queueName: string;
  errorClass: string;
  errorMessage: string;
  stackTrace: string | null;
  payloadJson: unknown;
  attemptsExhausted: number;
  status: string;
  createdAt: string;
  taskRun: { id: string; taskKey: string; label: string };
  workflowExecution: { id: string; executionCode: string };
  worker?: { workerCode: string } | null;
}

export function DlqPage() {
  const queryClient = useQueryClient();
  const canReplay = useAuthStore((s) => s.can("dlq:replay"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [statusFilter, setStatusFilter] = useState("UNRESOLVED");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectRow, setInspectRow] = useState<DlqRow | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["dlq", statusFilter],
    queryFn: () => apiRequest<DlqRow[]>(`/dlq?status=${statusFilter}`),
  });

  const replayMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/dlq/${id}/replay`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dlq"] });
      void queryClient.invalidateQueries({ queryKey: ["executions"] });
      pushToast({ tone: "success", title: "Dead-letter task replayed to queue" });
    },
  });

  const batchMut = useMutation({
    mutationFn: () =>
      apiRequest("/dlq/replay-batch", {
        method: "POST",
        body: JSON.stringify({ ids: selectedIds }),
      }),
    onSuccess: () => {
      setSelectedIds([]);
      void queryClient.invalidateQueries({ queryKey: ["dlq"] });
      pushToast({ tone: "success", title: "Selected dead-letter tasks replayed" });
    },
  });

  const discardMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/dlq/${id}/discard`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["dlq"] });
      pushToast({ tone: "info", title: "Dead-letter record discarded" });
    },
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Dead-letter queue</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Inspect exhausted or non-retryable failed tasks and replay them safely
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter dead letters"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setSelectedIds([]);
            }}
            className="dojs-input"
          >
            <option value="UNRESOLVED">Unresolved</option>
            <option value="REPLAYED">Replayed</option>
            <option value="DISCARDED">Discarded</option>
            <option value="ALL">All records</option>
          </select>

          {canReplay && selectedIds.length > 0 && (
            <button
              type="button"
              disabled={batchMut.isPending}
              onClick={() => batchMut.mutate()}
              className="dojs-btn dojs-btn-primary"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Replay selected ({selectedIds.length})</span>
            </button>
          )}
        </div>
      </div>

      <DataTable
        caption="Dead-letter records"
        loading={isLoading}
        error={error ? (error as Error).message : null}
        rows={data?.data ?? []}
        rowKey={(r) => r.id}
        onRowClick={(r) => setInspectRow(r)}
        emptyTitle="Dead-letter queue is clear"
        emptyDescription="No unresolved permanently failed tasks match this filter."
        columns={[
          {
            key: "pick",
            header: "Select",
            render: (r) => (
              <div onClick={(e) => e.stopPropagation()}>
                <input
                  type="checkbox"
                  aria-label={`Select ${r.taskRun.taskKey}`}
                  disabled={r.status !== "UNRESOLVED"}
                  checked={selectedIds.includes(r.id)}
                  onChange={() => toggleSelect(r.id)}
                />
              </div>
            ),
          },
          {
            key: "task",
            header: "Task",
            render: (r) => <span className="font-mono-num font-medium">{r.taskRun.taskKey}</span>,
          },
          {
            key: "run",
            header: "Execution",
            render: (r) => (
              <Link
                to={`/executions/${r.workflowExecution.id}`}
                onClick={(e) => e.stopPropagation()}
                className="font-mono-num hover:underline"
                style={{ color: "var(--active-fg)" }}
              >
                {r.workflowExecution.executionCode}
              </Link>
            ),
          },
          { key: "status", header: "State", render: (r) => <StatusBadge status={r.status} /> },
          {
            key: "error",
            header: "Failure reason",
            render: (r) => (
              <span className="font-mono-num block max-w-md truncate text-[12px]" style={{ color: "var(--err-fg)" }}>
                [{r.errorClass}] {r.errorMessage}
              </span>
            ),
          },
          {
            key: "attempts",
            header: "Attempts",
            align: "right",
            render: (r) => <span className="font-mono-num">{r.attemptsExhausted}</span>,
          },
          {
            key: "created",
            header: "Recorded",
            render: (r) => <span className="font-mono-num text-[12px]">{formatTimestamp(r.createdAt)}</span>,
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (r) => (
              <div className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                {canReplay && r.status === "UNRESOLVED" && (
                  <>
                    <button
                      type="button"
                      onClick={() => replayMut.mutate(r.id)}
                      className="dojs-btn dojs-btn-primary text-[12px]"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>Replay</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Discard ${r.taskRun.taskKey}`}
                      onClick={() => discardMut.mutate(r.id)}
                      className="dojs-btn text-[12px]"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            ),
          },
        ]}
      />

      <ModalDialog
        open={Boolean(inspectRow)}
        onClose={() => setInspectRow(null)}
        title={`Dead-letter details: ${inspectRow?.taskRun.taskKey ?? ""}`}
        maxWidth="720px"
      >
        {inspectRow && (
          <div className="space-y-4">
            <div
              className="font-mono-num rounded p-3 text-[12.5px]"
              style={{ backgroundColor: "var(--err-bg)", border: "1px solid var(--err-border)", color: "var(--err-fg)" }}
            >
              {inspectRow.errorMessage}
            </div>
            <div>
              <h3 className="mb-1 text-[13px] font-semibold">Payload snapshot</h3>
              <pre
                className="font-mono-num max-h-48 overflow-auto rounded p-3 text-[12px]"
                style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
              >
                {prettyJson(inspectRow.payloadJson)}
              </pre>
            </div>
            {inspectRow.stackTrace && (
              <div>
                <h3 className="mb-1 text-[13px] font-semibold">Stack trace</h3>
                <pre
                  className="font-mono-num max-h-48 overflow-auto rounded p-3 text-[11.5px]"
                  style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
                >
                  {inspectRow.stackTrace}
                </pre>
              </div>
            )}
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
