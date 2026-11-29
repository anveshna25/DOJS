import type { Prisma, PrismaClient } from "@prisma/client";
import type { DispatchFn, PublishFn } from "../dispatch/redisDispatch";
import { env } from "../config/env";

export function computeBackoffDelayMs(
  retryPolicyJson: unknown,
  attemptCount: number,
): number {
  const obj = (retryPolicyJson as Record<string, unknown>) ?? {};
  const backoffType = obj.backoffType === "FIXED" ? "FIXED" : "EXPONENTIAL";
  const baseDelayMs = typeof obj.baseDelayMs === "number" ? obj.baseDelayMs : 2000;
  const maxDelayMs = typeof obj.maxDelayMs === "number" ? obj.maxDelayMs : 60000;
  const raw =
    backoffType === "FIXED"
      ? baseDelayMs
      : baseDelayMs * Math.pow(2, Math.max(0, attemptCount - 1));
  return Math.min(maxDelayMs, raw);
}

export async function runWatchdogSweep(
  prisma: PrismaClient,
  dispatch: DispatchFn,
  publish: PublishFn,
): Promise<{ offlineWorkers: number; recoveredLeases: number }> {
  const now = new Date();
  const hbSetting = await prisma.systemSetting.findUnique({ where: { key: "heartbeatTimeoutMs" } });
  const heartbeatTimeoutMs =
    typeof hbSetting?.valueJson === "number" ? hbSetting.valueJson : env.HEARTBEAT_TIMEOUT_MS;

  const staleThreshold = new Date(now.getTime() - heartbeatTimeoutMs);
  const staleWorkers = await prisma.worker.findMany({
    where: {
      status: { in: ["ONLINE", "BUSY", "DRAINING"] },
      lastHeartbeatAt: { lt: staleThreshold },
    },
  });

  let offlineWorkers = 0;
  for (const worker of staleWorkers) {
    const res = await prisma.worker.updateMany({
      where: { id: worker.id, lastHeartbeatAt: { lt: staleThreshold }, status: { not: "OFFLINE" } },
      data: { status: "OFFLINE", activeTaskCount: 0 },
    });
    if (res.count === 1) {
      offlineWorkers++;
      await prisma.executionLog.create({
        data: {
          workerId: worker.id,
          level: "ERROR",
          eventType: "WORKER_OFFLINE",
          message: `Worker ${worker.workerCode} missed heartbeat threshold (${heartbeatTimeoutMs}ms), marked OFFLINE`,
        },
      });
      await publish({
        type: "worker:status",
        payload: {
          workerId: worker.id,
          workerCode: worker.workerCode,
          status: "OFFLINE",
          reason: "Heartbeat timeout exceeded",
          updatedAt: now.toISOString(),
        },
      });
    }
  }

  const expiredLeases = await prisma.taskLease.findMany({
    where: {
      status: "ACTIVE",
      expiresAt: { lt: now },
    },
    include: {
      taskRun: true,
      worker: true,
    },
    take: 50,
  });

  let recoveredLeases = 0;

  for (const lease of expiredLeases) {
    const tr = lease.taskRun;
    const canRetry = tr.attemptCount < tr.maxAttempts;
    const delayMs = canRetry ? computeBackoffDelayMs(tr.retryPolicyJson, tr.attemptCount) : 0;
    const nextRunAt = canRetry ? new Date(now.getTime() + delayMs) : null;
    const nextStatus = canRetry ? "RETRYING" : "DEAD_LETTER";

    const settled = await prisma.$transaction(async (tx) => {
      const leaseUpdate = await tx.taskLease.updateMany({
        where: { id: lease.id, status: "ACTIVE" },
        data: { status: "EXPIRED", releasedAt: now },
      });
      if (leaseUpdate.count !== 1) return false;

      await tx.taskAttempt.updateMany({
        where: {
          taskRunId: tr.id,
          fencingToken: lease.fencingToken,
          status: "RUNNING",
        },
        data: {
          status: "LEASE_EXPIRED",
          errorClass: "LEASE_EXPIRED",
          errorMessage: `Worker ${lease.worker.workerCode} lease expired without renewal`,
          endedAt: now,
        },
      });

      const trUpdate = await tx.taskRun.updateMany({
        where: {
          id: tr.id,
          status: "RUNNING",
          fencingToken: lease.fencingToken,
        },
        data: {
          status: nextStatus,
          nextRunAt,
          lastErrorClass: "LEASE_EXPIRED",
          lastErrorMessage: `Lease #${lease.fencingToken} expired on worker ${lease.worker.workerCode}`,
          ...(nextStatus === "DEAD_LETTER" ? { completedAt: now } : {}),
        },
      });
      if (trUpdate.count !== 1) return false;

      if (nextStatus === "DEAD_LETTER") {
        await tx.deadLetterRecord.upsert({
          where: { taskRunId: tr.id },
          update: {
            workerId: lease.workerId,
            errorClass: "LEASE_EXPIRED",
            errorMessage: `Lease #${lease.fencingToken} expired and attempts exhausted (${tr.attemptCount}/${tr.maxAttempts})`,
            attemptsExhausted: tr.attemptCount,
            status: "UNRESOLVED",
          },
          create: {
            taskRunId: tr.id,
            workflowExecutionId: tr.workflowExecutionId,
            workerId: lease.workerId,
            handler: tr.handler,
            queueName: tr.queueName,
            payloadJson: tr.inputPayloadJson as Prisma.InputJsonValue,
            errorClass: "LEASE_EXPIRED",
            errorMessage: `Lease #${lease.fencingToken} expired and attempts exhausted (${tr.attemptCount}/${tr.maxAttempts})`,
            attemptsExhausted: tr.attemptCount,
          },
        });
      }

      return true;
    });

    if (!settled) continue;
    recoveredLeases++;

    await prisma.executionLog.create({
      data: {
        workflowExecutionId: tr.workflowExecutionId,
        taskRunId: tr.id,
        workerId: lease.workerId,
        attemptNumber: tr.attemptCount,
        level: "WARN",
        eventType: "LEASE_EXPIRED",
        message: `Lease ${lease.fencingToken} expired on ${lease.worker.workerCode}; task ${tr.taskKey} moved to ${nextStatus}${canRetry ? ` (retry in ${delayMs}ms)` : ""}`,
      },
    });

    await publish({
      type: "lease:event",
      payload: {
        action: "EXPIRED",
        taskRunId: tr.id,
        taskKey: tr.taskKey,
        executionId: tr.workflowExecutionId,
        workerId: lease.workerId,
        fencingToken: lease.fencingToken,
        timestamp: now.toISOString(),
      },
    });

    await publish({
      type: "task:updated",
      payload: {
        executionId: tr.workflowExecutionId,
        taskRunId: tr.id,
        taskKey: tr.taskKey,
        status: nextStatus,
        attemptCount: tr.attemptCount,
        fencingToken: lease.fencingToken,
        workerId: null,
        updatedAt: now.toISOString(),
      },
    });

    if (canRetry) {
      await dispatch({
        taskRunId: tr.id,
        queueName: tr.queueName,
        priority: tr.priority,
        attemptCount: tr.attemptCount,
        delayMs,
      });
    }
  }

  return { offlineWorkers, recoveredLeases };
}
