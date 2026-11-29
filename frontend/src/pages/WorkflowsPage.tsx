import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Plus } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface WorkflowItem {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isActive: boolean;
  latestVersion: number;
  updatedAt: string;
  versions: Array<{
    _count: { nodes: number; dependencies: number };
  }>;
  _count: { executions: number; schedules: number };
}

export function WorkflowsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = useAuthStore((s) => s.can("workflows:write"));
  const canTrigger = useAuthStore((s) => s.can("workflows:trigger"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const { data, isLoading, error } = useQuery({
    queryKey: ["workflows"],
    queryFn: () => apiRequest<WorkflowItem[]>("/workflows"),
  });

  const triggerMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ id: string; executionCode: string }>(`/workflows/${id}/trigger`, {
        method: "POST",
        body: JSON.stringify({ inputPayload: {} }),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["executions"] });
      pushToast({ tone: "success", title: `Started ${res.data.executionCode}` });
      navigate(`/executions/${res.data.id}`);
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Workflows</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Versioned directed acyclic graphs with validated dependency conditions
          </p>
        </div>

        {canWrite && (
          <Link to="/workflows/new" className="dojs-btn dojs-btn-primary">
            <Plus size={14} aria-hidden="true" />
            <span>New workflow</span>
          </Link>
        )}
      </div>

      <DataTable
        caption="Registered workflows"
        loading={isLoading}
        error={error ? (error as Error).message : null}
        rows={data?.data ?? []}
        rowKey={(w) => w.id}
        onRowClick={(w) => navigate(`/workflows/${w.id}`)}
        columns={[
          {
            key: "name",
            header: "Workflow",
            sortValue: (w) => w.name,
            render: (w) => (
              <div>
                <div className="font-medium" style={{ color: "var(--active-fg)" }}>{w.name}</div>
                <div className="font-mono-num text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                  {w.slug}
                </div>
              </div>
            ),
          },
          {
            key: "status",
            header: "State",
            render: (w) => <StatusBadge status={w.isActive ? "ACTIVE" : "PAUSED"} />,
          },
          {
            key: "version",
            header: "Version",
            render: (w) => <span className="font-mono-num">v{w.latestVersion}</span>,
          },
          {
            key: "topology",
            header: "DAG shape",
            render: (w) => {
              const counts = w.versions[0]?._count;
              return (
                <span className="font-mono-num text-[12px]" style={{ color: "var(--text-secondary)" }}>
                  {counts?.nodes ?? 0} nodes / {counts?.dependencies ?? 0} edges
                </span>
              );
            },
          },
          {
            key: "runs",
            header: "Executions",
            align: "right",
            sortValue: (w) => w._count.executions,
            render: (w) => <span className="font-mono-num">{w._count.executions}</span>,
          },
          {
            key: "updated",
            header: "Updated",
            render: (w) => (
              <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
                {formatTimestamp(w.updatedAt)}
              </span>
            ),
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (w) => (
              <div className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                {canWrite && (
                  <Link to={`/workflows/${w.id}/builder`} className="dojs-btn text-[12px]">
                    Builder
                  </Link>
                )}
                {canTrigger && (
                  <button
                    type="button"
                    onClick={() => triggerMutation.mutate(w.id)}
                    className="dojs-btn dojs-btn-primary text-[12px]"
                  >
                    <Play size={12} aria-hidden="true" />
                    <span>Trigger</span>
                  </button>
                )}
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
