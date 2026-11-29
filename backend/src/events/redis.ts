import { Queue } from "bullmq";
import IORedis from "ioredis";
import { QUEUE_NAMES, REDIS_EVENTS_CHANNEL, type DojsRealtimeEvent, type QueueName } from "@dojs/shared";
import { env } from "../config/env";
import { logger } from "../config/logger";

export function createRedisClient(name: string): IORedis {
  const client = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy(times) {
      return Math.min(times * 500, 5000);
    },
  });

  client.on("error", (err) => {
    logger.warn({ redisClient: name, err: err.message }, "Redis connection error");
  });
  client.on("ready", () => {
    logger.info({ redisClient: name }, "Redis connection ready");
  });

  return client;
}

const publisher = createRedisClient("backend-publisher");
const queueConnection = createRedisClient("backend-bullmq");
const queues = new Map<string, Queue>();

function getQueue(queueName: string): Queue {
  const normalized = QUEUE_NAMES.includes(queueName as QueueName) ? queueName : "default";
  let q = queues.get(normalized);
  if (!q) {
    q = new Queue(`dojs-${normalized}`, {
      connection: queueConnection,
      defaultJobOptions: {
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });
    queues.set(normalized, q);
  }
  return q;
}

export async function publishRealtimeEvent(event: DojsRealtimeEvent): Promise<void> {
  try {
    if (publisher.status !== "ready") {
      return;
    }
    await publisher.publish(REDIS_EVENTS_CHANNEL, JSON.stringify(event));
  } catch (err) {
    logger.warn({ eventType: event.type, err: (err as Error).message }, "Failed to publish realtime event");
  }
}

export async function enqueueTaskDispatch(params: {
  taskRunId: string;
  queueName: string;
  priority: number;
  attemptCount: number;
  delayMs?: number;
}): Promise<boolean> {
  try {
    if (queueConnection.status !== "ready") {
      return false;
    }
    const q = getQueue(params.queueName);
    const bullPriority = Math.max(1, 101 - params.priority);
    await q.add(
      "execute-task",
      { taskRunId: params.taskRunId, attemptCount: params.attemptCount },
      {
        jobId: `task-${params.taskRunId}-a${params.attemptCount}`,
        priority: bullPriority,
        delay: params.delayMs && params.delayMs > 0 ? params.delayMs : 0,
      },
    );
    return true;
  } catch (err) {
    logger.warn({ taskRunId: params.taskRunId, err: (err as Error).message }, "Redis dispatch skipped; PG holds task state");
    return false;
  }
}

export async function getQueueDepthStats(): Promise<Record<string, { waiting: number; delayed: number; active: number }>> {
  const stats: Record<string, { waiting: number; delayed: number; active: number }> = {};
  for (const name of QUEUE_NAMES) {
    try {
      if (queueConnection.status !== "ready") {
        stats[name] = { waiting: 0, delayed: 0, active: 0 };
        continue;
      }
      const counts = await getQueue(name).getJobCounts("waiting", "delayed", "active");
      stats[name] = {
        waiting: counts.waiting ?? 0,
        delayed: counts.delayed ?? 0,
        active: counts.active ?? 0,
      };
    } catch {
      stats[name] = { waiting: 0, delayed: 0, active: 0 };
    }
  }
  return stats;
}

export async function checkRedisHealth(): Promise<boolean> {
  try {
    if (publisher.status !== "ready") return false;
    const pong = await publisher.ping();
    return pong === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedisConnections(): Promise<void> {
  for (const q of queues.values()) {
    await q.close().catch(() => undefined);
  }
  await publisher.quit().catch(() => undefined);
  await queueConnection.quit().catch(() => undefined);
}
