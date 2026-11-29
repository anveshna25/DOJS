import { Router } from "express";
import { prisma } from "../../db/prisma";
import { checkRedisHealth, getQueueDepthStats } from "../../events/redis";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { ok } from "../../utils/errors";

export const analyticsRouter = Router();
analyticsRouter.use(requireAuth);

analyticsRouter.get("/overview", requirePermission("analytics:read"), async (_req, res) => {
  const now = new Date();
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [
    executionGroups,
    workers,
    task24h,
    retryAttempts24h,
    dlqUnresolved,
    activeLeases,
    queueDepthStats,
    redisConnected,
  ] = await Promise.all([
    prisma.workflowExecution.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.worker.findMany({ select: { id: true, status: true, concurrency: true, activeTaskCount: true } }),
    prisma.taskAttempt.groupBy({
      by: ["status"],
      where: { startedAt: { gte: since24h } },
      _count: { _all: true },
    }),
    prisma.taskAttempt.count({
      where: { startedAt: { gte: since24h }, attemptNumber: { gt: 1 } },
    }),
    prisma.deadLetterRecord.count({ where: { status: "UNRESOLVED" } }),
    prisma.taskLease.count({ where: { status: "ACTIVE" } }),
    getQueueDepthStats(),
    checkRedisHealth(),
  ]);

  const runsByStatus: Record<string, number> = {};
  let totalRuns = 0;
  for (const row of executionGroups) {
    runsByStatus[row.status] = row._count._all;
    totalRuns += row._count._all;
  }

  let succeeded24h = 0;
  let failed24h = 0;
  let totalFinished24h = 0;
  for (const row of task24h) {
    if (row.status === "SUCCEEDED") succeeded24h += row._count._all;
    if (row.status === "FAILED" || row.status === "LEASE_EXPIRED" || row.status === "TIMED_OUT") {
      failed24h += row._count._all;
    }
    if (row.status !== "RUNNING") totalFinished24h += row._count._all;
  }

  const onlineWorkers = workers.filter((w) => w.status === "ONLINE" || w.status === "BUSY").length;
  const totalSlots = workers.reduce((acc, w) => (w.status !== "OFFLINE" ? acc + w.concurrency : acc), 0);
  const busySlots = workers.reduce((acc, w) => (w.status !== "OFFLINE" ? acc + w.activeTaskCount : acc), 0);

  const pgReadyByQueue = await prisma.taskRun.groupBy({
    by: ["queueName"],
    where: { status: { in: ["READY", "QUEUED", "RETRYING"] } },
    _count: { _all: true },
  });

  const queueDepthByQueue: Record<string, number> = {
    default: queueDepthStats.default?.waiting + queueDepthStats.default?.delayed || 0,
    reports: queueDepthStats.reports?.waiting + queueDepthStats.reports?.delayed || 0,
    notifications: queueDepthStats.notifications?.waiting + queueDepthStats.notifications?.delayed || 0,
    "pdf-render": queueDepthStats["pdf-render"]?.waiting + queueDepthStats["pdf-render"]?.delayed || 0,
  };
  for (const row of pgReadyByQueue) {
    queueDepthByQueue[row.queueName] = Math.max(queueDepthByQueue[row.queueName] ?? 0, row._count._all);
  }
  const totalQueueDepth = Object.values(queueDepthByQueue).reduce((a, b) => a + b, 0);

  const recentDurations = await prisma.taskRun.findMany({
    where: { durationMs: { not: null }, completedAt: { gte: since24h } },
    select: { durationMs: true },
    orderBy: { durationMs: "asc" },
    take: 500,
  });
  const p95LatencyMs =
    recentDurations.length > 0
      ? recentDurations[Math.min(recentDurations.length - 1, Math.floor(recentDurations.length * 0.95))]!.durationMs ?? 0
      : 0;

  ok(res, {
    totalRuns,
    runsByStatus,
    workersOnline: onlineWorkers,
    workersTotal: workers.length,
    busySlots,
    totalSlots,
    totalQueueDepth,
    queueDepthByQueue,
    activeLeases,
    dlqUnresolved,
    retries24h: retryAttempts24h,
    successRate24h: totalFinished24h > 0 ? Number(((succeeded24h / totalFinished24h) * 100).toFixed(1)) : 100,
    failed24h,
    p95TaskDurationMs: p95LatencyMs,
    redisConnected,
  });
});

analyticsRouter.get("/timeseries", requirePermission("analytics:read"), async (_req, res) => {
  const now = new Date();
  const start = new Date(now.getTime() - 23 * 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);

  const attempts = await prisma.taskAttempt.findMany({
    where: { startedAt: { gte: start } },
    select: {
      startedAt: true,
      status: true,
      attemptNumber: true,
      durationMs: true,
      errorClass: true,
      taskRun: { select: { handler: true } },
    },
    orderBy: { startedAt: "asc" },
  });

  const bucketMap = new Map<
    string,
    { hour: string; completed: number; retried: number; failed: number }
  >();
  for (let i = 0; i < 24; i++) {
    const t = new Date(start.getTime() + i * 3600000);
    const label = `${String(t.getHours()).padStart(2, "0")}:00`;
    bucketMap.set(label, { hour: label, completed: 0, retried: 0, failed: 0 });
  }

  const handlerDurations = new Map<string, number[]>();
  const failureClasses: Record<string, number> = {};

  for (const a of attempts) {
    const label = `${String(a.startedAt.getHours()).padStart(2, "0")}:00`;
    const bucket = bucketMap.get(label);
    if (bucket) {
      if (a.status === "SUCCEEDED") bucket.completed += 1;
      else if (a.status !== "RUNNING") bucket.failed += 1;
      if (a.attemptNumber > 1) bucket.retried += 1;
    }

    if (a.durationMs !== null) {
      const h = a.taskRun.handler;
      const list = handlerDurations.get(h) ?? [];
      list.push(a.durationMs);
      handlerDurations.set(h, list);
    }

    if (a.errorClass) {
      failureClasses[a.errorClass] = (failureClasses[a.errorClass] ?? 0) + 1;
    }
  }

  const latencyByHandler = Array.from(handlerDurations.entries()).map(([handler, durs]) => {
    const sorted = [...durs].sort((a, b) => a - b);
    const avg = Math.round(sorted.reduce((s, n) => s + n, 0) / sorted.length);
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
    return { handler, count: sorted.length, avgMs: avg, p95Ms: p95 };
  });

  ok(res, {
    hourly: Array.from(bucketMap.values()),
    latencyByHandler,
    failureClasses: Object.entries(failureClasses).map(([name, count]) => ({ name, count })),
  });
});
