import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PauseCircle, PlayCircle } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatRelativeAge, formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface WorkerRow {
  id: string;
  workerCode: string;
  hostname: string;
  pid: number;
  status: string;
  concurrency: number;
  activeTaskCount: number;
  capabilitiesJson: string[];
  completedCount: number;
  failedCount: number;
  cpuLoadPercent: number;
  memoryUsageMb: number;
  lastHeartbeatAt: string;
  registeredAt: string;
  leases: Array<{ id: string; fencingToken: number; taskRun: { id: string; taskKey: string } }>;
  heartbeats: Array<{ id: string; status: string; recordedAt: string }>;
}

interface LeaseRow {
  id: string;
  fencingToken: number;
  status: string;
  acquiredAt: string;
  expiresAt: string;
  releasedAt: string | null;
  worker: { id: string; workerCode: string; status: string };
  taskRun: {
    id: string;
    taskKey: string;
    handler: string;
    status: string;
    workflowExecution: { id: string; executionCode: string };
  };
}

function HeartbeatStrip({ beats, isOffline }: { beats: WorkerRow["heartbeats"]; isOffline: boolean }) {
  const slots = 20;
  const recent = beats.slice(-slots);
  return (
    <svg width="110" height="16" role="img" aria-label={`Last ${recent.length} heartbeats`}>
      {Array.from({ length: slots }).map((_, idx) => {
        const beatIndex = idx - (slots - recent.length);
        const present = beatIndex >= 0;
        const fill = !present
          ? "#272C35"
          : isOffline && idx === slots - 1
            ? "#ED6A62"
            : "#3EC98A";
        return (
          <rect
            key={idx}
            x={idx * 5.5}
            y={present ? 2 : 8}
            width={3}
            height={present ? 12 : 4}
            rx={0.5}
            fill={fill}
          />
        );
      })}
    </svg>
  );
}

export function WorkersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canControl = useAuthStore((s) => s.can("workers:control"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [tab, setTab] = useState<"registry" | "leases">("registry");

  const { data: workersRes, isLoading: wLoading, error: wErr } = useQuery({
    queryKey: ["workers"],
    queryFn: () => apiRequest<WorkerRow[]>("/workers"),
    refetchInterval: 4000,
  });

  const { data: leasesRes, isLoading: lLoading } = useQuery({
    queryKey: ["leases"],
    queryFn: () => apiRequest<LeaseRow[]>("/workers/leases"),
    enabled: tab === "leases",
    refetchInterval: 4000,
  });

  const drainMut = useMutation({
    mutationFn: ({ id, drain }: { id: string; drain: boolean }) =>
      apiRequest(`/workers/${id}/${drain ? "drain" : "resume"}`, { method: "POST" }),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["workers"] });
      pushToast({ tone: "info", title: vars.drain ? "Worker draining enabled" : "Worker resumed" });
    },
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[19px] font-semibold">Worker fleet & leases</h1>
        <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
          Independent Node.js worker runtimes registered with heartbeat monitoring and transactional lease tokens
        </p>
      </div>

      <div className="flex gap-1 border-b" style={{ borderColor: "var(--border-subtle)" }}>
        <button
          type="button"
          onClick={() => setTab("registry")}
          className="border-b-2 px-3.5 py-2 text-[13px] font-medium"
          style={{
            borderColor: tab === "registry" ? "var(--accent-primary)" : "transparent",
            color: tab === "registry" ? "var(--text-primary)" : "var(--text-muted)",
          }}
        >
          Registry ({workersRes?.data.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab("leases")}
          className="border-b-2 px-3.5 py-2 text-[13px] font-medium"
          style={{
            borderColor: tab === "leases" ? "var(--accent-primary)" : "transparent",
            color: tab === "leases" ? "var(--text-primary)" : "var(--text-muted)",
          }}
        >
          Task leases
        </button>
      </div>

      {tab === "registry" ? (
        <DataTable
          caption="Worker fleet registry"
          loading={wLoading}
          error={wErr ? (wErr as Error).message : null}
          rows={workersRes?.data ?? []}
          rowKey={(w) => w.id}
          onRowClick={(w) => navigate(`/workers/${w.id}`)}
          emptyTitle="No workers registered"
          emptyDescription="Start one or more independent worker processes (`npm run dev:worker`) to begin claiming ready tasks."
          columns={[
            {
              key: "code",
              header: "Worker ID",
              sortValue: (w) => w.workerCode,
              render: (w) => (
                <div>
                  <div className="font-mono-num font-medium" style={{ color: "var(--active-fg)" }}>{w.workerCode}</div>
                  <div className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {w.hostname} pid {w.pid}
                  </div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              sortValue: (w) => w.status,
              render: (w) => <StatusBadge status={w.status} />,
            },
            {
              key: "current",
              header: "Active task",
              render: (w) => (
                <span className="font-mono-num text-[12px]">
                  {w.leases[0]?.taskRun.taskKey ?? "--"}
                </span>
              ),
            },
            {
              key: "slots",
              header: "Slots",
              render: (w) => (
                <div className="flex items-center gap-2">
                  <div className="h-1.5 w-16 overflow-hidden rounded-xs" style={{ backgroundColor: "var(--bg-canvas)" }}>
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.min(100, (w.activeTaskCount / Math.max(1, w.concurrency)) * 100)}%`,
                        backgroundColor: "var(--active-fg)",
                      }}
                    />
                  </div>
                  <span className="font-mono-num text-[12px]">
                    {w.activeTaskCount}/{w.concurrency}
                  </span>
                </div>
              ),
            },
            {
              key: "counts",
              header: "Done / Failed",
              render: (w) => (
                <span className="font-mono-num text-[12px]">
                  {w.completedCount} / {w.failedCount}
                </span>
              ),
            },
            {
              key: "cadence",
              header: "Heartbeats (2m)",
              render: (w) => <HeartbeatStrip beats={w.heartbeats} isOffline={w.status === "OFFLINE"} />,
            },
            {
              key: "lastBeat",
              header: "Last heartbeat",
              render: (w) => (
                <span
                  className="font-mono-num text-[12px]"
                  style={{ color: w.status === "OFFLINE" ? "var(--err-fg)" : "var(--text-secondary)" }}
                >
                  {formatRelativeAge(w.lastHeartbeatAt)}
                </span>
              ),
            },
            {
              key: "actions",
              header: "Actions",
              align: "right",
              render: (w) => (
                <div onClick={(e) => e.stopPropagation()}>
                  {canControl && w.status !== "OFFLINE" && (
                    <button
                      type="button"
                      onClick={() => drainMut.mutate({ id: w.id, drain: w.status !== "DRAINING" })}
                      className="dojs-btn text-[12px]"
                    >
                      {w.status === "DRAINING" ? (
                        <>
                          <PlayCircle size={12} aria-hidden="true" />
                          <span>Resume</span>
                        </>
                      ) : (
                        <>
                          <PauseCircle size={12} aria-hidden="true" />
                          <span>Drain</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              ),
            },
          ]}
        />
      ) : (
        <DataTable
          caption="Task leases and fencing tokens"
          loading={lLoading}
          rows={leasesRes?.data ?? []}
          rowKey={(l) => l.id}
          onRowClick={(l) => navigate(`/tasks/${l.taskRun.id}`)}
          columns={[
            { key: "fence", header: "Fence token", render: (l) => <span className="font-mono-num font-medium">#{l.fencingToken}</span> },
            { key: "task", header: "Task", render: (l) => <span className="font-mono-num">{l.taskRun.taskKey}</span> },
            { key: "run", header: "Execution", render: (l) => <span className="font-mono-num">{l.taskRun.workflowExecution.executionCode}</span> },
            { key: "worker", header: "Worker", render: (l) => <span className="font-mono-num">{l.worker.workerCode}</span> },
            { key: "status", header: "Lease status", render: (l) => <StatusBadge status={l.status} /> },
            { key: "acq", header: "Acquired", render: (l) => <span className="font-mono-num text-[12px]">{formatTimestamp(l.acquiredAt)}</span> },
            { key: "exp", header: "Expires", render: (l) => <span className="font-mono-num text-[12px]">{formatTimestamp(l.expiresAt)}</span> },
          ]}
        />
      )}
    </div>
  );
}
