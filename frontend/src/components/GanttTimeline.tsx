import { formatDuration } from "../lib/format";

export interface GanttTaskRow {
  id: string;
  taskKey: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  attempts: Array<{
    attemptNumber: number;
    status: string;
    worker?: { workerCode: string } | null;
    startedAt: string;
    endedAt: string | null;
  }>;
}

export function GanttTimeline({
  executionStartedAt,
  tasks,
  selectedTaskId,
  onSelectTask,
}: {
  executionStartedAt: string | null;
  tasks: GanttTaskRow[];
  selectedTaskId?: string | null;
  onSelectTask?: (taskId: string) => void;
}) {
  const startAnchor = executionStartedAt
    ? new Date(executionStartedAt).getTime()
    : tasks[0]?.startedAt
      ? new Date(tasks[0].startedAt).getTime()
      : Date.now();

  const endTimes = tasks.flatMap((t) => {
    const vals: number[] = [];
    if (t.completedAt) vals.push(new Date(t.completedAt).getTime());
    if (t.startedAt) vals.push(new Date(t.startedAt).getTime() + (t.durationMs ?? 500));
    return vals;
  });

  const maxEnd = Math.max(startAnchor + 1000, ...endTimes, Date.now() - startAnchor < 120000 ? Date.now() : 0);
  const totalSpanMs = Math.max(500, maxEnd - startAnchor);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="surface-panel overflow-hidden">
      <div
        className="flex items-center justify-between px-4 py-2.5 text-[12px]"
        style={{ borderBottom: "1px solid var(--border-subtle)", color: "var(--text-muted)" }}
      >
        <span className="font-medium" style={{ color: "var(--text-secondary)" }}>
          Synchronized execution waterfall
        </span>
        <div className="font-mono-num flex w-[58%] justify-between">
          {ticks.map((frac) => (
            <span key={frac}>{formatDuration(Math.round(totalSpanMs * frac))}</span>
          ))}
        </div>
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">
        {tasks.map((task) => {
          const latestAttempt = task.attempts[task.attempts.length - 1];
          const workerCode = latestAttempt?.worker?.workerCode ?? "--";
          const taskStart = task.startedAt ? new Date(task.startedAt).getTime() : null;
          const taskEnd = task.completedAt
            ? new Date(task.completedAt).getTime()
            : taskStart
              ? Math.max(taskStart + 250, Date.now())
              : null;

          const leftPct =
            taskStart !== null
              ? Math.max(0, Math.min(96, ((taskStart - startAnchor) / totalSpanMs) * 100))
              : 0;
          const widthPct =
            taskStart !== null && taskEnd !== null
              ? Math.max(2.5, Math.min(100 - leftPct, ((taskEnd - taskStart) / totalSpanMs) * 100))
              : 0;

          const barColor =
            task.status === "SUCCEEDED"
              ? "var(--ok-fg)"
              : task.status === "RUNNING"
                ? "var(--active-fg)"
                : task.status === "RETRYING"
                  ? "var(--warn-fg)"
                  : task.status === "FAILED" || task.status === "DEAD_LETTER"
                    ? "var(--err-fg)"
                    : "var(--neutral-fg)";

          const selected = selectedTaskId === task.id;

          return (
            <button
              key={task.id}
              type="button"
              onClick={() => onSelectTask?.(task.id)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-surface-2)]"
              style={selected ? { backgroundColor: "var(--bg-surface-3)" } : undefined}
            >
              <span className="font-mono-num w-40 shrink-0 truncate text-[12.5px]">
                {task.taskKey}
              </span>
              <span
                className="font-mono-num w-28 shrink-0 truncate text-[12px]"
                style={{ color: "var(--text-muted)" }}
              >
                {workerCode}
              </span>

              <div className="relative h-5 flex-1 rounded bg-[var(--bg-canvas)]">
                {taskStart !== null ? (
                  <div
                    className="absolute top-1 bottom-1 rounded-sm"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: barColor,
                    }}
                    title={`${task.taskKey} (${task.status}, attempts ${task.attemptCount}/${task.maxAttempts})`}
                  />
                ) : (
                  <span
                    className="font-mono-num px-2 text-[11.5px] leading-5"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {task.status === "SKIPPED" ? "skipped upstream branch" : "waiting on upstream"}
                  </span>
                )}
              </div>

              <span
                className="font-mono-num w-20 shrink-0 text-right text-[12px]"
                style={{ color: "var(--text-secondary)" }}
              >
                {formatDuration(task.durationMs)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
