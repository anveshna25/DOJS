import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { TERMINAL_TASK_STATUSES } from "@dojs/shared";
import { prisma } from "../../db/prisma";
import { enqueueTaskDispatch, publishRealtimeEvent } from "../../events/redis";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { appendExecutionLog, recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const executionsRouter = Router();
executionsRouter.use(requireAuth);

executionsRouter.get("/", requirePermission("executions:read"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const workflowId = typeof req.query.workflowId === "string" ? req.query.workflowId : undefined;
  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25)));
  const page = Math.max(1, Number(req.query.page ?? 1));

  const where: Prisma.WorkflowExecutionWhereInput = {
    ...(status && status !== "ALL" ? { status: status as Prisma.EnumWorkflowExecutionStatusFilter } : {}),
    ...(workflowId ? { workflowId } : {}),
    ...(search
      ? {
          OR: [
            { executionCode: { contains: search, mode: "insensitive" } },
            { workflow: { name: { contains: search, mode: "insensitive" } } },
            { workflow: { slug: { contains: search, mode: "insensitive" } } },
            { job: { name: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [total, items, countsRaw] = await Promise.all([
    prisma.workflowExecution.count({ where }),
    prisma.workflowExecution.findMany({
      where,
      include: {
        workflow: { select: { id: true, name: true, slug: true } },
        workflowVersion: { select: { versionNumber: true } },
        job: { select: { id: true, name: true, slug: true } },
        triggeredBy: { select: { id: true, name: true, email: true } },
        taskRuns: {
          orderBy: [{ createdAt: "asc" }, { taskKey: "asc" }],
          select: { id: true, taskKey: true, label: true, status: true, durationMs: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.workflowExecution.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
  ]);

  const statusCounts: Record<string, number> = {};
  for (const row of countsRaw) {
    statusCounts[row.status] = row._count._all;
  }

  ok(res, items, { page, limit, total, statusCounts });
});

executionsRouter.get("/:id", requirePermission("executions:read"), async (req, res) => {
  const id = String(req.params.id);
  const execution = await prisma.workflowExecution.findFirst({
    where: { OR: [{ id: /^[0-9a-f-]{36}$/i.test(id) ? id : "00000000-0000-0000-0000-000000000000" }, { executionCode: id }] },
    include: {
      workflow: true,
      workflowVersion: {
        include: {
          nodes: true,
          dependencies: true,
        },
      },
      job: true,
      schedule: true,
      triggeredBy: { select: { id: true, name: true, email: true } },
      taskRuns: {
        orderBy: [{ createdAt: "asc" }, { taskKey: "asc" }],
        include: {
          attempts: {
            orderBy: { attemptNumber: "asc" },
            include: { worker: { select: { id: true, workerCode: true } } },
          },
          leases: {
            orderBy: { fencingToken: "desc" },
            include: { worker: { select: { id: true, workerCode: true } } },
          },
          dlqRecord: true,
        },
      },
      logs: {
        orderBy: { timestamp: "asc" },
        take: 500,
        include: { worker: { select: { id: true, workerCode: true } } },
      },
    },
  });

  if (!execution) {
    throw new AppError(404, "EXECUTION_NOT_FOUND", "Workflow execution not found");
  }

  ok(res, execution);
});

executionsRouter.post("/:id/cancel", requirePermission("executions:control"), async (req, res) => {
  const id = String(req.params.id);
  const execution = await prisma.workflowExecution.findUnique({
    where: { id },
    include: { taskRuns: true },
  });
  if (!execution) throw new AppError(404, "EXECUTION_NOT_FOUND", "Execution not found");

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.workflowExecution.update({
      where: { id },
      data: {
        status: "CANCELLED",
        completedAt: now,
        durationMs: execution.startedAt ? now.getTime() - execution.startedAt.getTime() : 0,
      },
    });

    await tx.taskRun.updateMany({
      where: {
        workflowExecutionId: id,
        status: { in: ["PENDING", "READY", "QUEUED", "RETRYING", "RUNNING"] },
      },
      data: { status: "CANCELLED", completedAt: now },
    });

    await tx.taskLease.updateMany({
      where: {
        status: "ACTIVE",
        taskRun: { workflowExecutionId: id },
      },
      data: { status: "RELEASED", releasedAt: now },
    });
  });

  await appendExecutionLog({
    workflowExecutionId: id,
    level: "WARN",
    eventType: "EXECUTION_CANCELLED",
    message: `Execution ${execution.executionCode} cancelled by operator ${req.user!.email}`,
  });

  await publishRealtimeEvent({
    type: "execution:updated",
    payload: {
      executionId: id,
      executionCode: execution.executionCode,
      status: "CANCELLED",
      durationMs: 0,
      updatedAt: now.toISOString(),
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "EXECUTION_CANCELLED",
    resourceType: "EXECUTION",
    resourceId: id,
    ipAddress: req.ip,
  });

  ok(res, { cancelled: true });
});

executionsRouter.post("/:id/rerun-failed", requirePermission("executions:control"), async (req, res) => {
  const id = String(req.params.id);
  const execution = await prisma.workflowExecution.findUnique({
    where: { id },
    include: { taskRuns: true },
  });
  if (!execution) throw new AppError(404, "EXECUTION_NOT_FOUND", "Execution not found");

  const targets = execution.taskRuns.filter(
    (t) => t.status === "FAILED" || t.status === "DEAD_LETTER" || t.status === "CANCELLED",
  );
  if (targets.length === 0) {
    throw new AppError(400, "NOTHING_TO_RERUN", "No failed or dead-letter tasks in this execution");
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.workflowExecution.update({
      where: { id },
      data: { status: "RUNNING", completedAt: null, durationMs: null },
    });

    for (const tr of targets) {
      await tx.taskRun.update({
        where: { id: tr.id },
        data: {
          status: "READY",
          nextRunAt: now,
          lastErrorMessage: null,
          lastErrorClass: null,
          completedAt: null,
          maxAttempts: tr.attemptCount + 3,
        },
      });
    }

    await tx.taskRun.updateMany({
      where: { workflowExecutionId: id, status: "SKIPPED" },
      data: { status: "PENDING" },
    });
  });

  for (const tr of targets) {
    await enqueueTaskDispatch({
      taskRunId: tr.id,
      queueName: tr.queueName,
      priority: tr.priority,
      attemptCount: tr.attemptCount,
    });
  }

  await appendExecutionLog({
    workflowExecutionId: id,
    level: "INFO",
    eventType: "EXECUTION_RERUN",
    message: `Re-queued ${targets.length} failed task(s) in ${execution.executionCode}`,
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "EXECUTION_RERUN_FAILED",
    resourceType: "EXECUTION",
    resourceId: id,
    details: { taskCount: targets.length },
    ipAddress: req.ip,
  });

  const nonTerminalCount = execution.taskRuns.filter((t) => !TERMINAL_TASK_STATUSES.has(t.status)).length;
  ok(res, { requeued: targets.length, pendingOther: nonTerminalCount });
});
