import type { LogLevel, Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";
import { publishRealtimeEvent } from "../events/redis";

export async function recordAuditLog(params: {
  actorUserId?: string | null;
  actorWorkerId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actorUserId: params.actorUserId ?? null,
      actorWorkerId: params.actorWorkerId ?? null,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      detailsJson: (params.details ?? {}) as Prisma.InputJsonValue,
      ipAddress: params.ipAddress ?? null,
    },
  });
}

export async function appendExecutionLog(params: {
  workflowExecutionId?: string | null;
  taskRunId?: string | null;
  workerId?: string | null;
  attemptNumber?: number | null;
  level?: LogLevel;
  eventType?: string;
  message: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const row = await prisma.executionLog.create({
    data: {
      workflowExecutionId: params.workflowExecutionId ?? null,
      taskRunId: params.taskRunId ?? null,
      workerId: params.workerId ?? null,
      attemptNumber: params.attemptNumber ?? null,
      level: params.level ?? "INFO",
      eventType: params.eventType ?? "SYSTEM",
      message: params.message,
      metadataJson: (params.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });

  await publishRealtimeEvent({
    type: "log:appended",
    payload: {
      id: row.id,
      executionId: row.workflowExecutionId,
      taskRunId: row.taskRunId,
      workerId: row.workerId,
      attemptNumber: row.attemptNumber,
      level: row.level,
      eventType: row.eventType,
      message: row.message,
      timestamp: row.timestamp.toISOString(),
    },
  });
}
