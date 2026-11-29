import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pause, Play, Plus, Trash2 } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface ScheduleRow {
  id: string;
  name: string;
  targetType: "WORKFLOW" | "JOB";
  scheduleType: "IMMEDIATE" | "DELAYED" | "CRON";
  cronExpression: string | null;
  timezone: string;
  runAt: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  status: string;
  workflow?: { id: string; name: string; slug: string } | null;
  job?: { id: string; name: string; slug: string } | null;
}

export function SchedulesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = useAuthStore((s) => s.can("schedules:write"));
  const canTrigger = useAuthStore((s) => s.can("workflows:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [targetType, setTargetType] = useState<"WORKFLOW" | "JOB">("WORKFLOW");
  const [targetId, setTargetId] = useState("");
  const [scheduleType, setScheduleType] = useState<"CRON" | "DELAYED" | "IMMEDIATE">("CRON");
  const [cronExpression, setCronExpression] = useState("*/5 * * * *");
  const [timezone, setTimezone] = useState("UTC");
  const [delayMinutes, setDelayMinutes] = useState(5);
  const [previewRuns, setPreviewRuns] = useState<string[]>([]);
  const [formErr, setFormErr] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["schedules"],
    queryFn: () => apiRequest<ScheduleRow[]>("/schedules"),
  });

  const { data: workflows } = useQuery({
    queryKey: ["workflows"],
    queryFn: () => apiRequest<Array<{ id: string; name: string }>>("/workflows"),
    enabled: open,
  });

  const { data: jobs } = useQuery({
    queryKey: ["jobs"],
    queryFn: () => apiRequest<Array<{ id: string; name: string }>>("/jobs"),
    enabled: open,
  });

  const runPreview = async () => {
    setFormErr(null);
    try {
      const res = await apiRequest<{ upcomingRuns: string[] }>("/schedules/preview", {
        method: "POST",
        body: JSON.stringify({ cronExpression, timezone }),
      });
      setPreviewRuns(res.data.upcomingRuns);
    } catch (err) {
      setFormErr((err as Error).message);
      setPreviewRuns([]);
    }
  };

  const createMut = useMutation({
    mutationFn: async (e: FormEvent) => {
      e.preventDefault();
      setFormErr(null);
      const resolvedId =
        targetId || (targetType === "WORKFLOW" ? workflows?.data[0]?.id : jobs?.data[0]?.id);
      if (!resolvedId) throw new Error("Choose a workflow or job target");

      const runAt =
        scheduleType === "DELAYED"
          ? new Date(Date.now() + delayMinutes * 60000).toISOString()
          : null;

      return apiRequest("/schedules", {
        method: "POST",
        body: JSON.stringify({
          name,
          targetType,
          workflowId: targetType === "WORKFLOW" ? resolvedId : null,
          jobId: targetType === "JOB" ? resolvedId : null,
          scheduleType,
          cronExpression: scheduleType === "CRON" ? cronExpression : null,
          timezone,
          runAt,
        }),
      });
    },
    onSuccess: () => {
      setOpen(false);
      setName("");
      void queryClient.invalidateQueries({ queryKey: ["schedules"] });
      pushToast({ tone: "success", title: "Schedule saved" });
    },
    onError: (err) => setFormErr((err as Error).message),
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "PAUSED" }) =>
      apiRequest(`/schedules/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const triggerNowMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string; executionCode: string }>(`/schedules/${id}/trigger-now`, { method: "POST" }),
    onSuccess: (res) => {
      pushToast({ tone: "success", title: `Triggered ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/schedules/${id}`, { method: "DELETE" }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["schedules"] }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Schedules</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Timezone-aware recurring cron triggers and delayed one-shot schedules evaluated by the Scheduler daemon
          </p>
        </div>
        {canWrite && (
          <button type="button" onClick={() => setOpen(true)} className="dojs-btn dojs-btn-primary">
            <Plus size={14} aria-hidden="true" />
            <span>New schedule</span>
          </button>
        )}
      </div>

      <DataTable
        caption="Configured schedules"
        loading={isLoading}
        error={error ? (error as Error).message : null}
        rows={data?.data ?? []}
        rowKey={(s) => s.id}
        columns={[
          { key: "name", header: "Schedule", render: (s) => <span className="font-medium">{s.name}</span> },
          {
            key: "target",
            header: "Target",
            render: (s) => (
              <span className="font-mono-num text-[12px]">
                {s.workflow?.slug ?? s.job?.slug ?? "--"}
              </span>
            ),
          },
          {
            key: "type",
            header: "Trigger rule",
            render: (s) => (
              <span className="font-mono-num text-[12px]">
                {s.scheduleType === "CRON"
                  ? `cron (${s.cronExpression}) [${s.timezone}]`
                  : s.scheduleType}
              </span>
            ),
          },
          { key: "status", header: "State", render: (s) => <StatusBadge status={s.status} /> },
          {
            key: "next",
            header: "Next run",
            render: (s) => <span className="font-mono-num text-[12px]">{formatTimestamp(s.nextRunAt)}</span>,
          },
          {
            key: "last",
            header: "Last run",
            render: (s) => (
              <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
                {formatTimestamp(s.lastRunAt)}
              </span>
            ),
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (s) => (
              <div className="flex justify-end gap-1.5">
                {canWrite && s.scheduleType !== "IMMEDIATE" && (
                  <button
                    type="button"
                    onClick={() => toggleMut.mutate({ id: s.id, status: s.status === "ACTIVE" ? "PAUSED" : "ACTIVE" })}
                    className="dojs-btn text-[12px]"
                  >
                    <Pause size={12} aria-hidden="true" />
                    <span>{s.status === "ACTIVE" ? "Pause" : "Resume"}</span>
                  </button>
                )}
                {canTrigger && (
                  <button
                    type="button"
                    onClick={() => triggerNowMut.mutate(s.id)}
                    className="dojs-btn dojs-btn-primary text-[12px]"
                  >
                    <Play size={12} aria-hidden="true" />
                    <span>Run now</span>
                  </button>
                )}
                {canWrite && (
                  <button
                    type="button"
                    aria-label={`Delete schedule ${s.name}`}
                    onClick={() => deleteMut.mutate(s.id)}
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

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Create schedule">
        <form onSubmit={(e) => createMut.mutate(e)} className="space-y-4">
          <div>
            <label htmlFor="sch-name" className="mb-1 block text-[13px] font-medium">
              Schedule name
            </label>
            <input
              id="sch-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Hourly Finance Check"
              className="dojs-input w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sch-ttype" className="mb-1 block text-[13px] font-medium">
                Target type
              </label>
              <select
                id="sch-ttype"
                value={targetType}
                onChange={(e) => {
                  setTargetType(e.target.value as "WORKFLOW" | "JOB");
                  setTargetId("");
                }}
                className="dojs-input w-full"
              >
                <option value="WORKFLOW">Workflow</option>
                <option value="JOB">Job</option>
              </select>
            </div>
            <div>
              <label htmlFor="sch-target" className="mb-1 block text-[13px] font-medium">
                Target
              </label>
              <select
                id="sch-target"
                value={targetId || (targetType === "WORKFLOW" ? workflows?.data[0]?.id : jobs?.data[0]?.id) || ""}
                onChange={(e) => setTargetId(e.target.value)}
                className="dojs-input w-full"
              >
                {(targetType === "WORKFLOW" ? workflows?.data ?? [] : jobs?.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="sch-type" className="mb-1 block text-[13px] font-medium">
                Mode
              </label>
              <select
                id="sch-type"
                value={scheduleType}
                onChange={(e) => setScheduleType(e.target.value as "CRON" | "DELAYED" | "IMMEDIATE")}
                className="dojs-input w-full"
              >
                <option value="CRON">Recurring Cron</option>
                <option value="DELAYED">Delayed One-Shot</option>
                <option value="IMMEDIATE">Immediate</option>
              </select>
            </div>

            {scheduleType === "CRON" && (
              <>
                <div>
                  <label htmlFor="sch-cron" className="mb-1 block text-[13px] font-medium">
                    Cron expression
                  </label>
                  <input
                    id="sch-cron"
                    value={cronExpression}
                    onChange={(e) => setCronExpression(e.target.value)}
                    className="dojs-input font-mono-num w-full"
                  />
                </div>
                <div>
                  <label htmlFor="sch-tz" className="mb-1 block text-[13px] font-medium">
                    Timezone
                  </label>
                  <input
                    id="sch-tz"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="dojs-input font-mono-num w-full"
                  />
                </div>
              </>
            )}

            {scheduleType === "DELAYED" && (
              <div>
                <label htmlFor="sch-delay" className="mb-1 block text-[13px] font-medium">
                  Delay (minutes)
                </label>
                <input
                  id="sch-delay"
                  type="number"
                  min={1}
                  value={delayMinutes}
                  onChange={(e) => setDelayMinutes(Number(e.target.value))}
                  className="dojs-input font-mono-num w-full"
                />
              </div>
            )}
          </div>

          {scheduleType === "CRON" && (
            <div>
              <button type="button" onClick={runPreview} className="dojs-btn text-[12px] whitespace-nowrap">
                Preview next runs
              </button>
              {previewRuns.length > 0 && (
                <ul className="font-mono-num mt-2 space-y-0.5 text-[11.5px]" style={{ color: "var(--text-secondary)" }}>
                  {previewRuns.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {formErr && <p className="text-[13px]" style={{ color: "var(--err-fg)" }}>{formErr}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="dojs-btn">
              Cancel
            </button>
            <button type="submit" disabled={createMut.isPending} className="dojs-btn dojs-btn-primary">
              Create schedule
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
