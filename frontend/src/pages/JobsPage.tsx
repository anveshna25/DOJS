import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { HANDLER_CATALOG, QUEUE_NAMES } from "@dojs/shared";
import { Play, Plus, Trash2 } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface JobRow {
  id: string;
  name: string;
  slug: string;
  handler: string;
  queueName: string;
  priority: number;
  status: string;
  timeoutMs: number;
  leaseDurationMs: number;
  _count: { executions: number; schedules: number };
}

export function JobsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = useAuthStore((s) => s.can("jobs:write"));
  const canTrigger = useAuthStore((s) => s.can("jobs:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [handler, setHandler] = useState("noop");
  const [queueName, setQueueName] = useState("default");
  const [priority, setPriority] = useState(50);
  const [payloadText, setPayloadText] = useState('{\n  "workMs": 500\n}');
  const [formError, setFormError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["jobs"],
    queryFn: () => apiRequest<JobRow[]>("/jobs"),
  });

  const createMut = useMutation({
    mutationFn: async (e: FormEvent) => {
      e.preventDefault();
      setFormError(null);
      const payload = payloadText.trim() ? JSON.parse(payloadText) : {};
      return apiRequest<JobRow>("/jobs", {
        method: "POST",
        body: JSON.stringify({ name, handler, queueName, priority, payload }),
      });
    },
    onSuccess: (res) => {
      setOpen(false);
      setName("");
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      pushToast({ tone: "success", title: `Created job ${res.data.slug}` });
    },
    onError: (err) => setFormError((err as Error).message),
  });

  const runMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string; executionCode: string }>(`/jobs/${id}/run`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (res) => {
      pushToast({ tone: "success", title: `Queued ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/jobs/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      pushToast({ tone: "info", title: "Job removed" });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Jobs</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Reusable standalone job definitions with retry, priority, and lease policies
          </p>
        </div>
        {canWrite && (
          <button type="button" onClick={() => setOpen(true)} className="dojs-btn dojs-btn-primary">
            <Plus size={14} aria-hidden="true" />
            <span>Create job</span>
          </button>
        )}
      </div>

      <DataTable
        caption="Job definitions"
        loading={isLoading}
        error={error ? (error as Error).message : null}
        rows={data?.data ?? []}
        rowKey={(j) => j.id}
        onRowClick={(j) => navigate(`/jobs/${j.id}`)}
        columns={[
          {
            key: "name",
            header: "Job",
            sortValue: (j) => j.name,
            render: (j) => (
              <div>
                <div className="font-medium" style={{ color: "var(--active-fg)" }}>{j.name}</div>
                <div className="font-mono-num text-[11.5px]" style={{ color: "var(--text-muted)" }}>{j.slug}</div>
              </div>
            ),
          },
          { key: "handler", header: "Handler", render: (j) => <span className="font-mono-num">{j.handler}</span> },
          { key: "queue", header: "Queue", render: (j) => <span className="font-mono-num">{j.queueName}</span> },
          { key: "status", header: "Status", render: (j) => <StatusBadge status={j.status} /> },
          { key: "priority", header: "Priority", align: "right", render: (j) => <span className="font-mono-num">{j.priority}</span> },
          {
            key: "lease",
            header: "Lease / Timeout",
            render: (j) => (
              <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
                {formatDuration(j.leaseDurationMs)} / {formatDuration(j.timeoutMs)}
              </span>
            ),
          },
          {
            key: "runs",
            header: "Runs",
            align: "right",
            render: (j) => <span className="font-mono-num">{j._count.executions}</span>,
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (j) => (
              <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                {canTrigger && (
                  <button type="button" onClick={() => runMut.mutate(j.id)} className="dojs-btn dojs-btn-primary text-[12px]">
                    <Play size={12} aria-hidden="true" />
                    <span>Run</span>
                  </button>
                )}
                {canWrite && (
                  <button
                    type="button"
                    aria-label={`Delete job ${j.name}`}
                    onClick={() => deleteMut.mutate(j.id)}
                    className="dojs-btn dojs-btn-danger text-[12px]"
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            ),
          },
        ]}
      />

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Create standalone job">
        <form onSubmit={(e) => createMut.mutate(e)} className="space-y-4">
          <div>
            <label htmlFor="job-name" className="mb-1 block text-[13px] font-medium">
              Job name
            </label>
            <input
              id="job-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nightly Cache Reconciliation"
              className="dojs-input w-full"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="job-handler" className="mb-1 block text-[13px] font-medium">
                Handler
              </label>
              <select
                id="job-handler"
                value={handler}
                onChange={(e) => setHandler(e.target.value)}
                className="dojs-input w-full"
              >
                {HANDLER_CATALOG.map((h) => (
                  <option key={h.key} value={h.key}>
                    {h.key}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="job-queue" className="mb-1 block text-[13px] font-medium">
                Queue
              </label>
              <select
                id="job-queue"
                value={queueName}
                onChange={(e) => setQueueName(e.target.value)}
                className="dojs-input w-full"
              >
                {QUEUE_NAMES.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="job-priority" className="mb-1 block text-[13px] font-medium">
                Priority
              </label>
              <input
                id="job-priority"
                type="number"
                min={1}
                max={100}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
                className="dojs-input font-mono-num w-full"
              />
            </div>
          </div>

          <div>
            <label htmlFor="job-payload" className="mb-1 block text-[13px] font-medium">
              Default JSON payload
            </label>
            <textarea
              id="job-payload"
              rows={4}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              className="dojs-input font-mono-num w-full text-[12.5px]"
            />
          </div>

          {formError && (
            <p className="text-[13px]" style={{ color: "var(--err-fg)" }}>
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="dojs-btn">
              Cancel
            </button>
            <button type="submit" disabled={createMut.isPending} className="dojs-btn dojs-btn-primary">
              Save job
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
