import { Worker as BullWorker } from "bullmq";
import IORedis from "ioredis";
import { PrismaClient } from "@prisma/client";
import { REDIS_EVENTS_CHANNEL, type DojsRealtimeEvent } from "@dojs/shared";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { runTaskHandler, TaskExecutionError } from "../handlers/registry";
import type { WorkerIdentity } from "../registration/registerWorker";
import {
  claimTaskAtomically,
  completeTaskFenced,
  failTaskFenced,
  renewTaskLease,
} from "./claimService";
import { Queue } from "bullmq";

export function startWorkerEngine(params: {
  prisma: PrismaClient;
  identity: WorkerIdentity;
  isDraining: () => boolean;
  isShuttingDown: () => boolean;
  onActiveChange: (delta: number) => void;
  getActiveCount: () => number;
}) {
  const { prisma, identity } = params;

  const bullConn = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });
  const pubConn = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  bullConn.on("error", (err) => logger.warn({ err: err.message }, "Worker Redis error"));
  pubConn.on("error", (err) => logger.warn({ err: err.message }, "Worker pub error"));

  const dispatchQueues = new Map<string, Queue>();
  const getQueue = (name: string) => {
    let q = dispatchQueues.get(name);
    if (!q) {
      q = new Queue(`dojs-${name}`, { connection: bullConn });
      dispatchQueues.set(name, q);
    }
    return q;
  };

  const publish = async (ev: DojsRealtimeEvent) => {
    try {
      if (pubConn.status !== "ready") return;
      await pubConn.publish(REDIS_EVENTS_CHANNEL, JSON.stringify(ev));
    } catch {
      // Non-fatal
    }
  };

  const dispatch = async (d: {
    taskRunId: string;
    queueName: string;
    priority: number;
    attemptCount: number;
    delayMs?: number;
  }) => {
    try {
      if (bullConn.status !== "ready") return false;
      const q = getQueue(d.queueName);
      await q.add(
        "execute-task",
        { taskRunId: d.taskRunId, attemptCount: d.attemptCount },
        {
          jobId: `task-${d.taskRunId}-a${d.attemptCount}`,
          priority: Math.max(1, 101 - d.priority),
          delay: d.delayMs && d.delayMs > 0 ? d.delayMs : 0,
        },
      );
      return true;
    } catch {
      return false;
    }
  };

  const activePromises = new Set<Promise<void>>();

  const executeClaimed = async (targetTaskRunId?: string) => {
    if (params.isDraining() || params.isShuttingDown()) return;
    if (params.getActiveCount() >= env.WORKER_CONCURRENCY) return;

    const claimed = await claimTaskAtomically(prisma, {
      workerId: identity.workerId,
      queues: env.queues,
      capabilities: env.capabilities,
      concurrency: env.WORKER_CONCURRENCY,
      targetTaskRunId,
    });
    if (!claimed) return;

    const p = (async () => {
      params.onActiveChange(1);
      const startedMs = Date.now();
      const abortController = new AbortController();

      const logLine = async (level: "INFO" | "WARN" | "ERROR", message: string) => {
        const row = await prisma.executionLog.create({
          data: {
            workflowExecutionId: claimed.workflowExecutionId,
            taskRunId: claimed.taskRunId,
            workerId: identity.workerId,
            attemptNumber: claimed.attemptNumber,
            level,
            eventType: "HANDLER",
            message,
          },
        });
        await publish({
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
      };

      await publish({
        type: "lease:event",
        payload: {
          action: "ACTIVE",
          taskRunId: claimed.taskRunId,
          taskKey: claimed.taskKey,
          executionId: claimed.workflowExecutionId,
          workerId: identity.workerId,
          fencingToken: claimed.fencingToken,
          timestamp: new Date().toISOString(),
        },
      });
      await publish({
        type: "task:updated",
        payload: {
          executionId: claimed.workflowExecutionId,
          taskRunId: claimed.taskRunId,
          taskKey: claimed.taskKey,
          status: "RUNNING",
          attemptCount: claimed.attemptNumber,
          fencingToken: claimed.fencingToken,
          workerId: identity.workerId,
          updatedAt: new Date().toISOString(),
        },
      });

      await logLine(
        "INFO",
        `Claimed ${claimed.taskKey} (attempt ${claimed.attemptNumber}/${claimed.maxAttempts}, lease fence=${claimed.fencingToken}) on ${identity.workerCode}`,
      );

      const renewEvery = Math.max(1000, Math.floor(claimed.leaseDurationMs / 3));
      const renewTimer = setInterval(async () => {
        const stillValid = await renewTaskLease(prisma, {
          taskRunId: claimed.taskRunId,
          workerId: identity.workerId,
          fencingToken: claimed.fencingToken,
          leaseDurationMs: claimed.leaseDurationMs,
        });
        if (!stillValid) {
          logger.warn({ taskRunId: claimed.taskRunId, fence: claimed.fencingToken }, "Lease lost; aborting execution");
          abortController.abort();
        }
      }, renewEvery);

      const timeoutTimer = setTimeout(() => {
        abortController.abort();
      }, claimed.timeoutMs);

      try {
        const outputPayload = await runTaskHandler({
          executionCode: claimed.executionCode,
          taskKey: claimed.taskKey,
          handler: claimed.handler,
          attemptNumber: claimed.attemptNumber,
          fencingToken: claimed.fencingToken,
          idempotencyKey: claimed.idempotencyKey,
          inputPayload: claimed.inputPayload,
          upstreamOutputs: claimed.upstreamOutputs,
          log: logLine,
          signal: abortController.signal,
        });

        await completeTaskFenced(prisma, publish, {
          taskRunId: claimed.taskRunId,
          workflowExecutionId: claimed.workflowExecutionId,
          taskKey: claimed.taskKey,
          workerId: identity.workerId,
          attemptNumber: claimed.attemptNumber,
          fencingToken: claimed.fencingToken,
          outputPayload,
          durationMs: Date.now() - startedMs,
        });
      } catch (err) {
        const e = err as Error;
        const failureClass =
          e instanceof TaskExecutionError
            ? e.failureClass
            : abortController.signal.aborted
              ? "TIMEOUT"
              : "RETRYABLE";

        await logLine("ERROR", `Task failed (${failureClass}): ${e.message}`);
        await failTaskFenced(prisma, publish, dispatch, {
          taskRunId: claimed.taskRunId,
          workflowExecutionId: claimed.workflowExecutionId,
          taskKey: claimed.taskKey,
          handler: claimed.handler,
          queueName: claimed.queueName,
          priority: claimed.priority,
          workerId: identity.workerId,
          attemptNumber: claimed.attemptNumber,
          maxAttempts: claimed.maxAttempts,
          fencingToken: claimed.fencingToken,
          retryPolicyJson: claimed.retryPolicyJson,
          inputPayload: claimed.inputPayload,
          errorClass: failureClass,
          errorMessage: e.message,
          stackTrace: e.stack,
          durationMs: Date.now() - startedMs,
        });
      } finally {
        clearInterval(renewTimer);
        clearTimeout(timeoutTimer);
        params.onActiveChange(-1);
      }
    })();

    activePromises.add(p);
    p.finally(() => activePromises.delete(p));
    await p;
  };

  const bullWorkers: BullWorker[] = env.queues.map((qName) => {
    const bw = new BullWorker(
      `dojs-${qName}`,
      async (job) => {
        const taskRunId = typeof job.data?.taskRunId === "string" ? job.data.taskRunId : undefined;
        await executeClaimed(taskRunId);
      },
      {
        connection: bullConn,
        concurrency: env.WORKER_CONCURRENCY,
      },
    );
    bw.on("error", (err) => logger.warn({ queue: qName, err: err.message }, "BullMQ worker error"));
    return bw;
  });

  const fallbackTimer = setInterval(() => {
    void executeClaimed();
  }, env.WORKER_POLL_FALLBACK_INTERVAL_MS);

  return {
    stop: async () => {
      clearInterval(fallbackTimer);
      await Promise.all(bullWorkers.map((bw) => bw.close().catch(() => undefined)));
      if (activePromises.size > 0) {
        logger.info({ inFlight: activePromises.size }, "Waiting for in-flight tasks before shutdown...");
        await Promise.allSettled(Array.from(activePromises));
      }
      for (const q of dispatchQueues.values()) {
        await q.close().catch(() => undefined);
      }
      await bullConn.quit().catch(() => undefined);
      await pubConn.quit().catch(() => undefined);
    },
  };
}
