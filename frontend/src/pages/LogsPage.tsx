import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../lib/api";
import { formatTimestamp } from "../lib/format";
import { useRealtimeStore } from "../store/realtimeStore";

interface LogRow {
  id: string;
  level: string;
  eventType: string;
  message: string;
  timestamp: string;
  worker?: { id: string; workerCode: string } | null;
  taskRun?: { id: string; taskKey: string } | null;
  workflowExecution?: { id: string; executionCode: string } | null;
}

export function LogsPage() {
  const [level, setLevel] = useState("ALL");
  const [search, setSearch] = useState("");
  const liveConnected = useRealtimeStore((s) => s.connected);

  const { data, isLoading } = useQuery({
    queryKey: ["logs", { level, search }],
    queryFn: () => {
      const qs = new URLSearchParams({
        level,
        limit: "150",
        ...(search ? { search } : {}),
      });
      return apiRequest<LogRow[]>(`/logs?${qs.toString()}`);
    },
    refetchInterval: 4000,
  });

  const rows = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Execution logs</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Chronological log stream across workers, scheduler watchdog events, and task handlers
          </p>
        </div>
        <span className="font-mono-num text-[12px]" style={{ color: "var(--text-muted)" }}>
          Stream: {liveConnected ? "Socket.IO live" : "Polling"}
        </span>
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter log messages"
          aria-label="Filter logs"
          className="dojs-input min-w-[260px] flex-1"
        />
        <select
          aria-label="Filter log severity"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="dojs-input"
        >
          <option value="ALL">All levels</option>
          <option value="INFO">INFO</option>
          <option value="WARN">WARN</option>
          <option value="ERROR">ERROR</option>
          <option value="DEBUG">DEBUG</option>
        </select>
      </div>

      <div
        className="surface-panel font-mono-num max-h-[68vh] space-y-1 overflow-auto p-4 text-[12.5px]"
        aria-busy={isLoading}
      >
        {rows.length === 0 ? (
          <div style={{ color: "var(--text-muted)" }}>No log records match current filters.</div>
        ) : (
          rows.map((l) => (
            <div key={l.id} className="leading-relaxed">
              <span style={{ color: "var(--text-muted)" }}>{formatTimestamp(l.timestamp)} </span>
              <span
                style={{
                  color:
                    l.level === "ERROR"
                      ? "var(--err-fg)"
                      : l.level === "WARN"
                        ? "var(--warn-fg)"
                        : "var(--ok-fg)",
                }}
              >
                {l.level.padEnd(5)}{" "}
              </span>
              {l.workflowExecution && (
                <Link
                  to={`/executions/${l.workflowExecution.id}`}
                  className="hover:underline"
                  style={{ color: "var(--active-fg)" }}
                >
                  [{l.workflowExecution.executionCode}]{" "}
                </Link>
              )}
              {l.worker && <span style={{ color: "var(--text-secondary)" }}>{l.worker.workerCode} </span>}
              <span>{l.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
