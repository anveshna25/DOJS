import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { apiRequest } from "../lib/api";
import { ModalDialog } from "./ModalDialog";

const ROUTE_SHORTCUTS = [
  { label: "Dashboard overview", path: "/", category: "Navigate" },
  { label: "Workflow executions", path: "/executions", category: "Navigate" },
  { label: "Workflows & builder", path: "/workflows", category: "Navigate" },
  { label: "Jobs catalog", path: "/jobs", category: "Navigate" },
  { label: "Tasks & attempts", path: "/tasks", category: "Navigate" },
  { label: "Cron & delayed schedules", path: "/schedules", category: "Navigate" },
  { label: "Worker fleet & leases", path: "/workers", category: "Navigate" },
  { label: "Dead-letter queue", path: "/dlq", category: "Navigate" },
  { label: "Execution logs stream", path: "/logs", category: "Navigate" },
  { label: "Operational analytics", path: "/analytics", category: "Navigate" },
  { label: "Users & audit logs", path: "/admin/users", category: "Admin" },
  { label: "Runtime settings", path: "/settings", category: "Admin" },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const { data: runsData } = useQuery({
    queryKey: ["cmd-runs"],
    queryFn: () => apiRequest<Array<{ id: string; executionCode: string; status: string }>>("/executions?limit=8"),
    enabled: open,
  });

  const { data: wfData } = useQuery({
    queryKey: ["cmd-workflows"],
    queryFn: () => apiRequest<Array<{ id: string; name: string; slug: string }>>("/workflows"),
    enabled: open,
  });

  const { data: workersData } = useQuery({
    queryKey: ["cmd-workers"],
    queryFn: () => apiRequest<Array<{ id: string; workerCode: string; status: string }>>("/workers"),
    enabled: open,
  });

  const items = useMemo(() => {
    const all = [
      ...ROUTE_SHORTCUTS,
      ...(runsData?.data ?? []).map((r) => ({
        label: `${r.executionCode} (${r.status})`,
        path: `/executions/${r.id}`,
        category: "Execution",
      })),
      ...(wfData?.data ?? []).map((w) => ({
        label: `${w.name} (${w.slug})`,
        path: `/workflows/${w.id}`,
        category: "Workflow",
      })),
      ...(workersData?.data ?? []).map((w) => ({
        label: `${w.workerCode} (${w.status})`,
        path: `/workers/${w.id}`,
        category: "Worker",
      })),
    ];

    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 14);
    return all.filter((i) => i.label.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)).slice(0, 14);
  }, [query, runsData, wfData, workersData]);

  return (
    <ModalDialog open={open} onClose={onClose} title="Command palette" maxWidth="540px">
      <div className="relative">
        <Search
          size={15}
          aria-hidden="true"
          className="pointer-events-none absolute top-2.5 left-3"
          style={{ color: "var(--text-muted)" }}
        />
        <input
          type="search"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search routes, executions, workflows, or workers"
          aria-label="Search command palette"
          className="dojs-input w-full"
          style={{ paddingLeft: "2.4rem" }}
        />
      </div>

      <ul className="mt-3 max-h-80 divide-y divide-[var(--border-subtle)] overflow-y-auto">
        {items.length === 0 ? (
          <li className="py-6 text-center text-[13px]" style={{ color: "var(--text-muted)" }}>
            No matching pages, runs, or workers.
          </li>
        ) : (
          items.map((item) => (
            <li key={`${item.category}-${item.path}`}>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate(item.path);
                }}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-[13px] hover:bg-[var(--bg-surface-2)]"
              >
                <span>{item.label}</span>
                <span
                  className="font-mono-num rounded px-1.5 py-0.5 text-[11px]"
                  style={{
                    color: "var(--text-muted)",
                    backgroundColor: "var(--bg-surface-2)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {item.category}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
    </ModalDialog>
  );
}
