import type { FailureClass, Prisma, PrismaClient } from "@prisma/client";
import type { DojsRealtimeEvent } from "@dojs/shared";

export interface ClaimedTaskContext {
  taskRunId: string;
  workflowExecutionId: string;
  executionCode: string;
  taskKey: string;
  label: string;
  handler: string;
  queueName: string;
  priority: number;
  attemptNumber: number;
  maxAttempts: number;
  fencingToken: number;
  timeoutMs: number;
  leaseDurationMs: number;
  idempotencyKey: string | null;
  retryPolicyJson: unknown;
  inputPayload: Record<string, unknown>;
  upstreamOutputs: Record<string, unknown>;
}

export async function claimTaskAtomically(
  prisma: PrismaClient,
  params: {
    workerId: string;
    queues: readonly string[];
    capabilities: readonly string[];
    concurrency: number;
    targetTaskRunId?: string;
  },
): Promise<ClaimedTaskContext | null> {
  const now = new Date();

  const claimed = await prisma.$transaction(async (tx) => {
    const worker = await tx.worker.findUnique({ where: { id: params.workerId } });
    if (!worker || worker.status === "OFFLINE" || worker.status === "DRAINING") {
      return null;
    }
    if (worker.activeTaskCount >= params.concurrency) {
      return null;
    }

    const candidates = params.targetTaskRunId
      ? await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM task_runs
          WHERE id = ${params.targetTaskRunId}::uuid
            AND status::text IN ('READY', 'RETRYING')
            AND (next_run_at IS NULL OR next_run_at <= ${now})
            AND queue_name = ANY(${[...params.queues]}::text[])
            AND handler = ANY(${[...params.capabilities]}::text[])
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        `
      : await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM task_runs
          WHERE status::text IN ('READY', 'RETRYING')
            AND (next_run_at IS NULL OR next_run_at <= ${now})
            AND queue_name = ANY(${[...params.queues]}::text[])
            AND handler = ANY(${[...params.capabilities]}::text[])
          ORDER BY priority DESC, created_at ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        `;

    if (!candidates || candidates.length === 0) {
      return null;
    }

    const trId = candidates[0]!.id;
    const taskRun = await tx.taskRun.findUniqueOrThrow({
      where: { id: trId },
      include: { workflowExecution: true },
    });

    const nextAttempt = taskRun.attemptCount + 1;
    const nextFence = taskRun.fencingToken + 1;
    const leaseDurationMs = Math.max(2000, taskRun.leaseDurationMs);
    const expiresAt = new Date(now.getTime() + leaseDurationMs);

    await tx.taskLease.updateMany({
      where: { taskRunId: taskRun.id, status: "ACTIVE" },
      data: { status: "SUPERSEDED", releasedAt: now },
    });

    await tx.taskRun.update({
      where: { id: taskRun.id },
      data: {
        status: "RUNNING",
        attemptCount: nextAttempt,
        fencingToken: nextFence,
        startedAt: taskRun.startedAt ?? now,
      },
    });

    await tx.taskLease.create({
      data: {
        taskRunId: taskRun.id,
        workerId: params.workerId,
        fencingToken: nextFence,
        status: "ACTIVE",
        acquiredAt: now,
        lastRenewedAt: now,
        expiresAt,
      },
    });

    await tx.taskAttempt.create({
      data: {
        taskRunId: taskRun.id,
        workerId: params.workerId,
        attemptNumber: nextAttempt,
        fencingToken: nextFence,
        status: "RUNNING",
        startedAt: now,
      },
    });

    await tx.worker.update({
      where: { id: params.workerId },
      data: {
        activeTaskCount: { increment: 1 },
        status: "BUSY",
      },
    });

    const upstreamOutputs: Record<string, unknown> = {};
    if (taskRun.workflowNodeId) {
      const deps = await tx.taskDependency.findMany({
        where: { downstreamNodeId: taskRun.workflowNodeId },
        select: { upstreamNodeId: true },
      });
      if (deps.length > 0) {
        const upRuns = await tx.taskRun.findMany({
          where: {
            workflowExecutionId: taskRun.workflowExecutionId,
            workflowNodeId: { in: deps.map((d) => d.upstreamNodeId) },
            status: "SUCCEEDED",
          },
          select: { taskKey: true, outputPayloadJson: true },
        });
        for (const u of upRuns) {
          upstreamOutputs[u.taskKey] = u.outputPayloadJson ?? {};
        }
      }
    }

    return {
      taskRunId: taskRun.id,
      workflowExecutionId: taskRun.workflowExecutionId,
      executionCode: taskRun.workflowExecution.executionCode,
      taskKey: taskRun.taskKey,
      label: taskRun.label,
      handler: taskRun.handler,
      queueName: taskRun.queueName,
      priority: taskRun.priority,
      attemptNumber: nextAttempt,
      maxAttempts: taskRun.maxAttempts,
      fencingToken: nextFence,
      timeoutMs: taskRun.timeoutMs,
      leaseDurationMs,
      idempotencyKey: taskRun.idempotencyKey,
      retryPolicyJson: taskRun.retryPolicyJson,
      inputPayload: (taskRun.inputPayloadJson as Record<string, unknown>) ?? {},
      upstreamOutputs,
      expiresAt,
    };
  });

  if (!claimed) return null;
  return claimed;
}

export async function renewTaskLease(
  prisma: PrismaClient,
  params: {
    taskRunId: string;
    workerId: string;
    fencingToken: number;
    leaseDurationMs: number;
  },
): Promise<boolean> {
  const now = new Date();
  const nextExpiresAt = new Date(now.getTime() + params.leaseDurationMs);
  const res = await prisma.taskLease.updateMany({
    where: {
      taskRunId: params.taskRunId,
      workerId: params.workerId,
      fencingToken: params.fencingToken,
      status: "ACTIVE",
      expiresAt: { gt: now },
    },
    data: {
      lastRenewedAt: now,
      expiresAt: nextExpiresAt,
    },
  });
  return res.count === 1;
}

export async function completeTaskFenced(
  prisma: PrismaClient,
  publish: (ev: DojsRealtimeEvent) => Promise<void>,
  params: {
    taskRunId: string;
    workflowExecutionId: string;
    taskKey: string;
    workerId: string;
    attemptNumber: number;
    fencingToken: number;
    outputPayload: Record<string, unknown>;
    durationMs: number;
  },
): Promise<{ accepted: boolean }> {
  const now = new Date();

  const accepted = await prisma.$transaction(async (tx) => {
    const tr = await tx.taskRun.findUnique({ where: { id: params.taskRunId } });
    if (!tr || tr.fencingToken !== params.fencingToken || tr.status !== "RUNNING") {
      return false;
    }

    const leaseRes = await tx.taskLease.updateMany({
      where: {
        taskRunId: params.taskRunId,
        workerId: params.workerId,
        fencingToken: params.fencingToken,
        status: "ACTIVE",
      },
      data: { status: "RELEASED", releasedAt: now },
    });
    if (leaseRes.count !== 1) return false;

    await tx.taskAttempt.updateMany({
      where: {
        taskRunId: params.taskRunId,
        fencingToken: params.fencingToken,
        status: "RUNNING",
      },
      data: {
        status: "SUCCEEDED",
        durationMs: params.durationMs,
        endedAt: now,
      },
    });

    await tx.taskRun.update({
      where: { id: params.taskRunId },
      data: {
        status: "SUCCEEDED",
        outputPayloadJson: params.outputPayload as Prisma.InputJsonValue,
        completedAt: now,
        durationMs: params.durationMs,
      },
    });

    const w = await tx.worker.findUnique({ where: { id: params.workerId } });
    if (w) {
      const nextActive = Math.max(0, w.activeTaskCount - 1);
      await tx.worker.update({
        where: { id: w.id },
        data: {
          activeTaskCount: nextActive,
          completedCount: { increment: 1 },
          status: w.status === "DRAINING" || w.status === "OFFLINE" ? w.status : nextActive > 0 ? "BUSY" : "ONLINE",
        },
      });
    }

    return true;
  });

  if (!accepted) {
    await prisma.executionLog.create({
      data: {
        workflowExecutionId: params.workflowExecutionId,
        taskRunId: params.taskRunId,
        workerId: params.workerId,
        attemptNumber: params.attemptNumber,
        level: "WARN",
        eventType: "STALE_LEASE_REJECTED",
        message: `Stale completion rejected for ${params.taskKey}: lease token ${params.fencingToken} superseded`,
      },
    });
    await publish({
      type: "lease:event",
      payload: {
        action: "STALE_REJECTED",
        taskRunId: params.taskRunId,
        taskKey: params.taskKey,
        executionId: params.workflowExecutionId,
        workerId: params.workerId,
        fencingToken: params.fencingToken,
        timestamp: now.toISOString(),
      },
    });
    return { accepted: false };
  }

  await publish({
    type: "lease:event",
    payload: {
      action: "RELEASED",
      taskRunId: params.taskRunId,
      taskKey: params.taskKey,
      executionId: params.workflowExecutionId,
      workerId: params.workerId,
      fencingToken: params.fencingToken,
      timestamp: now.toISOString(),
    },
  });

  await publish({
    type: "task:updated",
    payload: {
      executionId: params.workflowExecutionId,
      taskRunId: params.taskRunId,
      taskKey: params.taskKey,
      status: "SUCCEEDED",
      attemptCount: params.attemptNumber,
      fencingToken: params.fencingToken,
      workerId: params.workerId,
      updatedAt: now.toISOString(),
    },
  });

  return { accepted: true };
}

export async function failTaskFenced(
  prisma: PrismaClient,
  publish: (ev: DojsRealtimeEvent) => Promise<void>,
  dispatch: (params: {
    taskRunId: string;
    queueName: string;
    priority: number;
    attemptCount: number;
    delayMs?: number;
  }) => Promise<boolean>,
  params: {
    taskRunId: string;
    workflowExecutionId: string;
    taskKey: string;
    handler: string;
    queueName: string;
    priority: number;
    workerId: string;
    attemptNumber: number;
    maxAttempts: number;
    fencingToken: number;
    retryPolicyJson: unknown;
    inputPayload: Record<string, unknown>;
    errorClass: FailureClass;
    errorMessage: string;
    stackTrace?: string;
    durationMs: number;
  },
): Promise<{ accepted: boolean; nextStatus?: string }> {
  const now = new Date();
  const canRetry =
    params.errorClass !== "NON_RETRYABLE" && params.attemptNumber < params.maxAttempts;

  const policy = (params.retryPolicyJson as Record<string, unknown>) ?? {};
  const backoffType = policy.backoffType === "FIXED" ? "FIXED" : "EXPONENTIAL";
  const baseDelayMs = typeof policy.baseDelayMs === "number" ? policy.baseDelayMs : 2000;
  const maxDelayMs = typeof policy.maxDelayMs === "number" ? policy.maxDelayMs : 60000;
  const delayMs = canRetry
    ? Math.min(
        maxDelayMs,
        backoffType === "FIXED"
          ? baseDelayMs
          : baseDelayMs * Math.pow(2, Math.max(0, params.attemptNumber - 1)),
      )
    : 0;
  const nextRunAt = canRetry ? new Date(now.getTime() + delayMs) : null;
  const nextStatus = canRetry ? "RETRYING" : "DEAD_LETTER";

  const settled = await prisma.$transaction(async (tx) => {
    const tr = await tx.taskRun.findUnique({ where: { id: params.taskRunId } });
    if (!tr || tr.fencingToken !== params.fencingToken || tr.status !== "RUNNING") {
      return false;
    }

    const leaseRes = await tx.taskLease.updateMany({
      where: {
        taskRunId: params.taskRunId,
        workerId: params.workerId,
        fencingToken: params.fencingToken,
        status: "ACTIVE",
      },
      data: { status: "RELEASED", releasedAt: now },
    });
    if (leaseRes.count !== 1) return false;

    await tx.taskAttempt.updateMany({
      where: {
        taskRunId: params.taskRunId,
        fencingToken: params.fencingToken,
        status: "RUNNING",
      },
      data: {
        status: params.errorClass === "TIMEOUT" ? "TIMED_OUT" : "FAILED",
        errorClass: params.errorClass,
        errorMessage: params.errorMessage,
        durationMs: params.durationMs,
        endedAt: now,
      },
    });

    await tx.taskRun.update({
      where: { id: params.taskRunId },
      data: {
        status: nextStatus,
        nextRunAt,
        lastErrorClass: params.errorClass,
        lastErrorMessage: params.errorMessage,
        ...(nextStatus === "DEAD_LETTER" ? { completedAt: now, durationMs: params.durationMs } : {}),
      },
    });

    if (nextStatus === "DEAD_LETTER") {
      await tx.deadLetterRecord.upsert({
        where: { taskRunId: params.taskRunId },
        update: {
          workerId: params.workerId,
          errorClass: params.errorClass,
          errorMessage: params.errorMessage,
          stackTrace: params.stackTrace ?? null,
          attemptsExhausted: params.attemptNumber,
          status: "UNRESOLVED",
        },
        create: {
          taskRunId: params.taskRunId,
          workflowExecutionId: params.workflowExecutionId,
          workerId: params.workerId,
          handler: params.handler,
          queueName: params.queueName,
          payloadJson: params.inputPayload as Prisma.InputJsonValue,
          errorClass: params.errorClass,
          errorMessage: params.errorMessage,
          stackTrace: params.stackTrace ?? null,
          attemptsExhausted: params.attemptNumber,
        },
      });
    }

    const w = await tx.worker.findUnique({ where: { id: params.workerId } });
    if (w) {
      const nextActive = Math.max(0, w.activeTaskCount - 1);
      await tx.worker.update({
        where: { id: w.id },
        data: {
          activeTaskCount: nextActive,
          failedCount: { increment: 1 },
          status: w.status === "DRAINING" || w.status === "OFFLINE" ? w.status : nextActive > 0 ? "BUSY" : "ONLINE",
        },
      });
    }

    return true;
  });

  if (!settled) {
    return { accepted: false };
  }

  await publish({
    type: "task:updated",
    payload: {
      executionId: params.workflowExecutionId,
      taskRunId: params.taskRunId,
      taskKey: params.taskKey,
      status: nextStatus,
      attemptCount: params.attemptNumber,
      fencingToken: params.fencingToken,
      workerId: null,
      updatedAt: now.toISOString(),
    },
  });

  if (canRetry) {
    await dispatch({
      taskRunId: params.taskRunId,
      queueName: params.queueName,
      priority: params.priority,
      attemptCount: params.attemptNumber,
      delayMs,
    });
  } else {
    const dlq = await prisma.deadLetterRecord.findUnique({ where: { taskRunId: params.taskRunId } });
    if (dlq) {
      await publish({
        type: "dlq:updated",
        payload: {
          dlqId: dlq.id,
          taskRunId: params.taskRunId,
          executionId: params.workflowExecutionId,
          status: "UNRESOLVED",
          timestamp: now.toISOString(),
        },
      });
    }
  }

  return { accepted: true, nextStatus };
}
