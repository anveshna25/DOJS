import type { PrismaClient, TaskRunStatus, WorkflowExecutionStatus } from "@prisma/client";
import { evaluateDownstreamReadiness } from "@dojs/shared";
import type { DispatchFn, PublishFn } from "../dispatch/redisDispatch";

export function deriveExecutionStatus(
  currentStatus: WorkflowExecutionStatus,
  taskStatuses: readonly TaskRunStatus[],
): WorkflowExecutionStatus {
  if (currentStatus === "CANCELLED") return "CANCELLED";
  if (taskStatuses.length === 0) return currentStatus;

  const hasPendingRoot = taskStatuses.some((s) => s === "READY" || s === "QUEUED" || s === "RUNNING");
  if (hasPendingRoot) return "RUNNING";

  if (taskStatuses.some((s) => s === "RETRYING")) return "RETRYING";
  if (taskStatuses.some((s) => s === "PENDING")) return "RUNNING";

  if (taskStatuses.some((s) => s === "DEAD_LETTER")) return "DEAD_LETTER";
  if (taskStatuses.some((s) => s === "FAILED")) return "FAILED";
  if (taskStatuses.every((s) => s === "CANCELLED" || s === "SKIPPED")) return "CANCELLED";
  return "COMPLETED";
}

export async function advanceDagExecutions(
  prisma: PrismaClient,
  dispatch: DispatchFn,
  publish: PublishFn,
): Promise<number> {
  const now = new Date();
  const activeExecutions = await prisma.workflowExecution.findMany({
    where: { status: { in: ["PENDING", "RUNNING", "RETRYING"] } },
    include: {
      workflowVersion: { include: { dependencies: true } },
      taskRuns: true,
    },
    take: 50,
  });

  let transitions = 0;

  for (const exec of activeExecutions) {
    if (exec.status === "PENDING") {
      const anyDue = exec.taskRuns.some(
        (t) => t.status === "READY" && (!t.nextRunAt || t.nextRunAt <= now),
      );
      if (anyDue) {
        await prisma.workflowExecution.update({
          where: { id: exec.id },
          data: { status: "RUNNING", startedAt: exec.startedAt ?? now },
        });
      }
    }

    const deps = exec.workflowVersion?.dependencies ?? [];
    const byNodeId = new Map(
      exec.taskRuns.filter((t) => t.workflowNodeId).map((t) => [t.workflowNodeId!, t]),
    );

    const readyToDispatch: typeof exec.taskRuns = [];

    for (const tr of exec.taskRuns) {
      if (tr.status !== "PENDING" || !tr.workflowNodeId) continue;

      const incoming = deps
        .filter((d) => d.downstreamNodeId === tr.workflowNodeId)
        .map((d) => ({
          upstreamStatus: byNodeId.get(d.upstreamNodeId)?.status ?? ("PENDING" as TaskRunStatus),
          condition: d.condition,
        }));

      const decision = evaluateDownstreamReadiness(incoming);
      if (decision === "READY") {
        const updated = await prisma.taskRun.updateMany({
          where: { id: tr.id, status: "PENDING" },
          data: { status: "READY", nextRunAt: now, queuedAt: now },
        });
        if (updated.count === 1) {
          tr.status = "READY";
          readyToDispatch.push(tr);
          transitions++;
          await publish({
            type: "task:updated",
            payload: {
              executionId: exec.id,
              taskRunId: tr.id,
              taskKey: tr.taskKey,
              status: "READY",
              attemptCount: tr.attemptCount,
              fencingToken: tr.fencingToken,
              workerId: null,
              updatedAt: now.toISOString(),
            },
          });
        }
      } else if (decision === "SKIP") {
        const updated = await prisma.taskRun.updateMany({
          where: { id: tr.id, status: "PENDING" },
          data: { status: "SKIPPED", completedAt: now },
        });
        if (updated.count === 1) {
          tr.status = "SKIPPED";
          transitions++;
          await prisma.executionLog.create({
            data: {
              workflowExecutionId: exec.id,
              taskRunId: tr.id,
              level: "WARN",
              eventType: "TASK_SKIPPED",
              message: `Skipped ${tr.taskKey} because upstream dependency did not satisfy condition`,
            },
          });
          await publish({
            type: "task:updated",
            payload: {
              executionId: exec.id,
              taskRunId: tr.id,
              taskKey: tr.taskKey,
              status: "SKIPPED",
              attemptCount: tr.attemptCount,
              fencingToken: tr.fencingToken,
              workerId: null,
              updatedAt: now.toISOString(),
            },
          });
        }
      }
    }

    for (const tr of readyToDispatch) {
      await dispatch({
        taskRunId: tr.id,
        queueName: tr.queueName,
        priority: tr.priority,
        attemptCount: tr.attemptCount,
      });
    }

    const nextExecStatus = deriveExecutionStatus(
      exec.status,
      exec.taskRuns.map((t) => t.status),
    );
    const isTerminal =
      nextExecStatus === "COMPLETED" ||
      nextExecStatus === "FAILED" ||
      nextExecStatus === "DEAD_LETTER" ||
      nextExecStatus === "CANCELLED";

    if (nextExecStatus !== exec.status) {
      const startAnchor = exec.startedAt ?? exec.createdAt;
      const durationMs = isTerminal ? Math.max(1, now.getTime() - startAnchor.getTime()) : null;
      await prisma.workflowExecution.update({
        where: { id: exec.id },
        data: {
          status: nextExecStatus,
          ...(isTerminal ? { completedAt: now, durationMs } : {}),
        },
      });
      await publish({
        type: "execution:updated",
        payload: {
          executionId: exec.id,
          executionCode: exec.executionCode,
          status: nextExecStatus,
          durationMs,
          updatedAt: now.toISOString(),
        },
      });
      if (isTerminal) {
        await prisma.executionLog.create({
          data: {
            workflowExecutionId: exec.id,
            level: nextExecStatus === "COMPLETED" ? "INFO" : "ERROR",
            eventType: "EXECUTION_SETTLED",
            message: `Execution ${exec.executionCode} finished with status ${nextExecStatus} (${durationMs}ms)`,
          },
        });
      }
    }
  }

  return transitions;
}
