import { PrismaClient } from "@prisma/client";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { startHeartbeatLoop } from "./heartbeat/heartbeatLoop";
import { deregisterWorker, registerWorkerWithRetry } from "./registration/registerWorker";
import { startWorkerEngine } from "./runtime/workerEngine";

async function main() {
  const prisma = new PrismaClient();
  const identity = await registerWorkerWithRetry();

  let activeCount = 0;
  let remoteDraining = false;
  let shuttingDown = false;

  const heartbeat = startHeartbeatLoop({
    prisma,
    identity,
    getActiveCount: () => activeCount,
    isDrainingLocal: () => remoteDraining || shuttingDown,
    onRemoteDrainChanged: (draining) => {
      remoteDraining = draining;
    },
  });

  const engine = startWorkerEngine({
    prisma,
    identity,
    isDraining: () => remoteDraining,
    isShuttingDown: () => shuttingDown,
    onActiveChange: (delta) => {
      activeCount = Math.max(0, activeCount + delta);
    },
    getActiveCount: () => activeCount,
  });

  logger.info(
    {
      workerCode: identity.workerCode,
      queues: env.queues,
      capabilities: env.capabilities,
      concurrency: env.WORKER_CONCURRENCY,
    },
    "DOJS Worker Runtime online",
  );

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal, workerCode: identity.workerCode }, "Graceful shutdown requested...");
    heartbeat.stop();
    await engine.stop();
    await deregisterWorker(identity);
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "Fatal worker startup error");
  process.exit(1);
});
