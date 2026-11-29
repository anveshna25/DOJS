import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { enqueueTaskDispatch, publishRealtimeEvent } from "../../events/redis";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { appendExecutionLog, recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const dlqRouter = Router();
dlqRouter.use(requireAuth);

async function replayDeadLetterRecord(
  id: string,
  userId: string,
  payloadOverride?: Record<string, unknown>,
) {
  const record = await prisma.deadLetterRecord.findUnique({
    where: { id },
    include: { taskRun: { include: { workflowExecution: true } } },
  });
  if (!record) throw new AppError(404, "DLQ_NOT_FOUND", "Dead-letter record not found");
  if (record.status === "REPLAYED") {
    throw new AppError(409, "ALREADY_REPLAYED", "Dead-letter record was already replayed");
  }

  const mergedInput = payloadOverride
    ? {
        ...((record.taskRun.inputPayloadJson as Record<string, unknown>) ?? {}),
        ...payloadOverride,
      }
    : undefined;

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.taskRun.update({
      where: { id: record.taskRunId },
      data: {
        status: "READY",
        nextRunAt: now,
        maxAttempts: record.taskRun.attemptCount + 3,
        lastErrorMessage: null,
        lastErrorClass: null,
        completedAt: null,
        ...(mergedInput ? { inputPayloadJson: mergedInput as Prisma.InputJsonValue } : {}),
      },
    });

    await tx.taskRun.updateMany({
      where: {
        workflowExecutionId: record.workflowExecutionId,
        status: "SKIPPED",
      },
      data: { status: "PENDING" },
    });

    await tx.workflowExecution.update({
      where: { id: record.workflowExecutionId },
      data: {
        status: "RUNNING",
        completedAt: null,
        durationMs: null,
      },
    });

    await tx.deadLetterRecord.update({
      where: { id },
      data: {
        status: "REPLAYED",
        replayedAt: now,
        replayedById: userId,
        replayExecutionId: record.workflowExecutionId,
      },
    });
  });

  await enqueueTaskDispatch({
    taskRunId: record.taskRunId,
    queueName: record.queueName,
    priority: record.taskRun.priority,
    attemptCount: record.taskRun.attemptCount,
  });

  await publishRealtimeEvent({
    type: "dlq:updated",
    payload: {
      dlqId: id,
      taskRunId: record.taskRunId,
      executionId: record.workflowExecutionId,
      status: "REPLAYED",
      timestamp: now.toISOString(),
    },
  });

  await appendExecutionLog({
    workflowExecutionId: record.workflowExecutionId,
    taskRunId: record.taskRunId,
    level: "INFO",
    eventType: "DLQ_REPLAYED",
    message: `DLQ record ${id} replayed for task ${record.taskRun.taskKey}`,
  });

  return record;
}

dlqRouter.get("/", requirePermission("dlq:read"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const handler = typeof req.query.handler === "string" ? req.query.handler : undefined;
  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;

  const where: Prisma.DeadLetterRecordWhereInput = {
    ...(status && status !== "ALL" ? { status: status as Prisma.EnumDlqStatusFilter } : {}),
    ...(handler ? { handler } : {}),
    ...(search
      ? {
          OR: [
            { errorMessage: { contains: search, mode: "insensitive" } },
            { handler: { contains: search, mode: "insensitive" } },
            { taskRun: { taskKey: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const items = await prisma.deadLetterRecord.findMany({
    where,
    include: {
      taskRun: { select: { id: true, taskKey: true, label: true, attemptCount: true, status: true } },
      workflowExecution: {
        select: {
          id: true,
          executionCode: true,
          workflow: { select: { id: true, name: true, slug: true } },
        },
      },
      worker: { select: { id: true, workerCode: true } },
      replayedBy: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  ok(res, items);
});

dlqRouter.post("/:id/replay", requirePermission("dlq:replay"), async (req, res) => {
  const parsed = z
    .object({ payloadOverride: z.record(z.string(), z.unknown()).optional() })
    .safeParse(req.body ?? {});
  const payloadOverride = parsed.success ? parsed.data.payloadOverride : undefined;
  const record = await replayDeadLetterRecord(String(req.params.id), req.user!.id, payloadOverride);
  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "DLQ_REPLAYED",
    resourceType: "DLQ",
    resourceId: record.id,
    details: { taskRunId: record.taskRunId, hasOverride: Boolean(payloadOverride) },
    ipAddress: req.ip,
  });
  ok(res, { replayed: true, id: record.id });
});

dlqRouter.post("/replay-batch", requirePermission("dlq:replay"), async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string().uuid()).min(1) }).parse(req.body);
  const replayedIds: string[] = [];
  for (const id of ids) {
    await replayDeadLetterRecord(id, req.user!.id);
    replayedIds.push(id);
  }
  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "DLQ_BATCH_REPLAYED",
    resourceType: "DLQ",
    details: { ids: replayedIds },
    ipAddress: req.ip,
  });
  ok(res, { replayedIds });
});

dlqRouter.post("/:id/discard", requirePermission("dlq:replay"), async (req, res) => {
  const id = String(req.params.id);
  const updated = await prisma.deadLetterRecord.update({
    where: { id },
    data: { status: "DISCARDED" },
  });

  await publishRealtimeEvent({
    type: "dlq:updated",
    payload: {
      dlqId: updated.id,
      taskRunId: updated.taskRunId,
      executionId: updated.workflowExecutionId,
      status: "DISCARDED",
      timestamp: new Date().toISOString(),
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "DLQ_DISCARDED",
    resourceType: "DLQ",
    resourceId: updated.id,
    ipAddress: req.ip,
  });

  ok(res, updated);
});
