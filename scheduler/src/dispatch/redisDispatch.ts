import { Queue } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, REDIS_EVENTS_CHANNEL, type DojsRealtimeEvent, type QueueName } from "@dojs/shared";
import { env } from "../config/env";
import { logger } from "../config/logger";

export type DispatchFn = (params: {
  taskRunId: string;
  queueName: string;
  priority: number;
  attemptCount: number;
  delayMs?: number;
}) => Promise<boolean>;

export type PublishFn = (event: DojsRealtimeEvent) => Promise<void>;

export function createSchedulerRedisBus(onReconnectReady?: () => void) {
  const queueConn = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  const pubConn = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  const queues = new Map<string, Queue>();

  queueConn.on("error", (err) => logger.warn({ err: err.message }, "Scheduler Redis queue error"));
  pubConn.on("error", (err) => logger.warn({ err: err.message }, "Scheduler Redis pub error"));

  queueConn.on("ready", () => {
    logger.info("Scheduler Redis ready; triggering reconciliation");
    if (onReconnectReady) onReconnectReady();
  });

  function getQueue(name: string): Queue {
    const normalized = QUEUE_NAMES.includes(name as QueueName) ? name : "default";
    let q = queues.get(normalized);
    if (!q) {
      q = new Queue(`dojs-${normalized}`, {
        connection: queueConn,
        defaultJobOptions: { removeOnComplete: 500, removeOnFail: 500 },
      });
      queues.set(normalized, q);
    }
    return q;
  }

  const dispatch: DispatchFn = async (params) => {
    try {
      if (queueConn.status !== "ready") return false;
      const q = getQueue(params.queueName);
      await q.add(
        "execute-task",
        { taskRunId: params.taskRunId, attemptCount: params.attemptCount },
        {
          jobId: `task-${params.taskRunId}-a${params.attemptCount}`,
          priority: Math.max(1, 101 - params.priority),
          delay: params.delayMs && params.delayMs > 0 ? params.delayMs : 0,
        },
      );
      return true;
    } catch (err) {
      logger.warn({ taskRunId: params.taskRunId, err: (err as Error).message }, "Dispatch deferred to reconciler");
      return false;
    }
  };

  const publish: PublishFn = async (event) => {
    try {
      if (pubConn.status !== "ready") return;
      await pubConn.publish(REDIS_EVENTS_CHANNEL, JSON.stringify(event));
    } catch {
      // Non-fatal: PostgreSQL holds authoritative state
    }
  };

  const close = async () => {
    for (const q of queues.values()) {
      await q.close().catch(() => undefined);
    }
    await queueConn.quit().catch(() => undefined);
    await pubConn.quit().catch(() => undefined);
  };

  return { dispatch, publish, isReady: () => queueConn.status === "ready", close };
}
