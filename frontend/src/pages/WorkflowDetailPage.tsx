import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Pencil, Play } from "lucide-react";
import { DagViewer } from "../components/DagViewer";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatDuration, formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface WorkflowFull {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  latestVersion: number;
  versions: Array<{
    id: string;
    versionNumber: number;
    dagHash: string;
    publishedAt: string;
    nodes: Array<{
      id: string;
      nodeKey: string;
      label: string;
      handler: string;
      queueName: string;
      positionX: number;
      positionY: number;
    }>;
    dependencies: Array<{
      id: string;
      upstreamNodeId: string;
      downstreamNodeId: string;
      condition: string;
    }>;
  }>;
  executions: Array<{
    id: string;
    executionCode: string;
    status: string;
    triggerSource: string;
    startedAt: string | null;
    createdAt: string;
    durationMs: number | null;
  }>;
}

export function WorkflowDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const canWrite = useAuthStore((s) => s.can("workflows:write"));
  const canTrigger = useAuthStore((s) => s.can("workflows:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [selectedVer, setSelectedVer] = useState<number | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["workflow", id],
    queryFn: () => apiRequest<WorkflowFull>(`/workflows/${id}`),
  });

  const triggerMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ id: string; executionCode: string }>(`/workflows/${id}/trigger`, {
        method: "POST",
        body: JSON.stringify({ inputPayload: {} }),
      }),
    onSuccess: (res) => {
      pushToast({ tone: "success", title: `Started ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
  });

  if (isLoading) return <div className="surface-panel p-6">Loading workflow…</div>;
  if (error || !data) {
    return (
      <div className="surface-panel p-6" style={{ color: "var(--err-fg)" }}>
        {(error as Error)?.message ?? "Workflow not found"}
      </div>
    );
  }

  const wf = data.data;
  const activeVersion =
    wf.versions.find((v) => v.versionNumber === selectedVer) ?? wf.versions[0];

  return (
    <div className="space-y-5">
      <div className="surface-panel flex flex-wrap items-start justify-between gap-4 p-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[19px] font-semibold">{wf.name}</h1>
            <StatusBadge status={wf.isActive ? "ACTIVE" : "PAUSED"} />
          </div>
          <p className="mt-1 text-[13px]" style={{ color: "var(--text-secondary)" }}>
            {wf.description ?? "Multi-stage DAG workflow definition"}
          </p>
          <div className="font-mono-num mt-2 text-[12px]" style={{ color: "var(--text-muted)" }}>
            slug: {wf.slug} | versions: {wf.versions.length}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select workflow version"
            value={activeVersion?.versionNumber ?? wf.latestVersion}
            onChange={(e) => setSelectedVer(Number(e.target.value))}
            className="dojs-input font-mono-num"
          >
            {wf.versions.map((v) => (
              <option key={v.id} value={v.versionNumber}>
                Version {v.versionNumber}
              </option>
            ))}
          </select>

          {canWrite && (
            <Link to={`/workflows/${wf.id}/builder`} className="dojs-btn">
              <Pencil size={14} aria-hidden="true" />
              <span>Edit in builder</span>
            </Link>
          )}
          {canTrigger && (
            <button
              type="button"
              disabled={triggerMutation.isPending}
              onClick={() => triggerMutation.mutate()}
              className="dojs-btn dojs-btn-primary"
            >
              <Play size={14} aria-hidden="true" />
              <span>Trigger run</span>
            </button>
          )}
        </div>
      </div>

      {activeVersion && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">
              DAG topology (v{activeVersion.versionNumber})
            </h2>
            <span className="font-mono-num text-[11.5px]" style={{ color: "var(--text-muted)" }}>
              sha256:{activeVersion.dagHash.slice(0, 12)}
            </span>
          </div>
          <DagViewer
            nodes={activeVersion.nodes}
            edges={activeVersion.dependencies}
            height={360}
          />
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-[14px] font-semibold">Recent runs</h2>
        <DataTable
          caption="Recent executions for workflow"
          rows={wf.executions}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/executions/${r.id}`)}
          emptyTitle="No runs recorded yet"
          emptyDescription="Trigger this workflow to materialize and dispatch its DAG stages."
          columns={[
            {
              key: "code",
              header: "Run ID",
              render: (r) => (
                <span className="font-mono-num" style={{ color: "var(--active-fg)" }}>
                  {r.executionCode}
                </span>
              ),
            },
            { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
            {
              key: "trigger",
              header: "Trigger",
              render: (r) => <span className="font-mono-num text-[12px]">{r.triggerSource}</span>,
            },
            {
              key: "started",
              header: "Started",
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
              render: (r) => <span className="font-mono-num">{formatDuration(r.durationMs)}</span>,
            },
          ]}
        />
      </section>
    </div>
  );
}
