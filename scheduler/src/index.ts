import { PrismaClient } from "@prisma/client";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { advanceDagExecutions } from "./dag/readinessEngine";
import { createSchedulerRedisBus } from "./dispatch/redisDispatch";
import { evaluateDueSchedules } from "./engine/scheduleEvaluator";
import { reconcilePendingTasks } from "./recovery/reconciler";
import { runWatchdogSweep } from "./recovery/watchdog";

async function main() {
  const prisma = new PrismaClient();
  let bus: ReturnType<typeof createSchedulerRedisBus>;
  let reconcileInFlight = false;

  const triggerReconcile = async () => {
    if (reconcileInFlight) return;
    reconcileInFlight = true;
    try {
      const count = await reconcilePendingTasks(prisma, bus.dispatch);
      if (count > 0) {
        logger.debug({ count }, "Reconciled pending/retrying tasks from PostgreSQL to Redis");
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "Reconciliation sweep error");
    } finally {
      reconcileInFlight = false;
    }
  };

  bus = createSchedulerRedisBus(() => {
    void triggerReconcile();
  });

  logger.info(
    {
      pollMs: env.SCHEDULER_POLL_INTERVAL_MS,
      watchdogMs: env.SCHEDULER_WATCHDOG_INTERVAL_MS,
      reconcileMs: env.SCHEDULER_RECONCILE_INTERVAL_MS,
    },
    "DOJS Scheduler Daemon started",
  );

  let ticking = false;
  const pollTimer = setInterval(async () => {
    if (ticking) return;
    ticking = true;
    try {
      await evaluateDueSchedules(prisma, bus.dispatch, bus.publish);
      await advanceDagExecutions(prisma, bus.dispatch, bus.publish);
    } catch (err) {
      logger.error({ err: (err as Error).message }, "Scheduler DAG/schedule tick error");
    } finally {
      ticking = false;
    }
  }, env.SCHEDULER_POLL_INTERVAL_MS);

  let watchdogRunning = false;
  const watchdogTimer = setInterval(async () => {
    if (watchdogRunning) return;
    watchdogRunning = true;
    try {
      const res = await runWatchdogSweep(prisma, bus.dispatch, bus.publish);
      if (res.offlineWorkers > 0 || res.recoveredLeases > 0) {
        logger.warn(res, "Watchdog sweep processed offline workers or expired leases");
      }
    } catch (err) {
      logger.error({ err: (err as Error).message }, "Watchdog tick error");
    } finally {
      watchdogRunning = false;
    }
  }, env.SCHEDULER_WATCHDOG_INTERVAL_MS);

  const reconcileTimer = setInterval(() => {
    void triggerReconcile();
  }, env.SCHEDULER_RECONCILE_INTERVAL_MS);

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down DOJS Scheduler Daemon...");
    clearInterval(pollTimer);
    clearInterval(watchdogTimer);
    clearInterval(reconcileTimer);
    await bus.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "Fatal scheduler startup error");
  process.exit(1);
});
