import os from "os";
import type { PrismaClient } from "@prisma/client";
import { env } from "../config/env";
import { logger } from "../config/logger";
import type { WorkerIdentity } from "../registration/registerWorker";

export function startHeartbeatLoop(params: {
  prisma: PrismaClient;
  identity: WorkerIdentity;
  getActiveCount: () => number;
  isDrainingLocal: () => boolean;
  onRemoteDrainChanged: (draining: boolean) => void;
}) {
  let seq = 1;
  let lastCpu = process.cpuUsage();
  let lastWall = Date.now();

  const beat = async () => {
    seq++;
    const nowWall = Date.now();
    const elapsedUs = Math.max(1000, (nowWall - lastWall) * 1000);
    const diff = process.cpuUsage(lastCpu);
    lastCpu = process.cpuUsage();
    lastWall = nowWall;

    const procCpu = ((diff.user + diff.system) / (elapsedUs * Math.max(1, os.cpus().length))) * 100;
    const osLoad = os.loadavg()[0] ? Math.min(100, (os.loadavg()[0] / Math.max(1, os.cpus().length)) * 100) : 0;
    const cpuLoadPercent = Number(Math.min(100, Math.max(procCpu, osLoad)).toFixed(1));
    const memoryUsageMb = Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
    const activeCount = params.getActiveCount();
    const status = params.isDrainingLocal()
      ? "DRAINING"
      : activeCount > 0
        ? "BUSY"
        : "ONLINE";

    try {
      const resp = await fetch(`${env.API_BASE_URL}/workers/${params.identity.workerId}/heartbeat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-worker-token": params.identity.workerToken,
        },
        body: JSON.stringify({
          status,
          activeTaskCount: activeCount,
          cpuLoadPercent,
          memoryUsageMb,
          sequence: seq,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { ok: boolean; data?: { status?: string } };
        if (json.data?.status === "DRAINING") {
          params.onRemoteDrainChanged(true);
        } else if (json.data?.status === "ONLINE" || json.data?.status === "BUSY") {
          params.onRemoteDrainChanged(false);
        }
        return;
      }
    } catch {
      // Fallback: preserve heartbeat in PostgreSQL if API temporarily restarts
    }

    try {
      const row = await params.prisma.worker.findUnique({ where: { id: params.identity.workerId } });
      if (row) {
        const effectiveStatus = row.status === "DRAINING" ? "DRAINING" : status;
        params.onRemoteDrainChanged(row.status === "DRAINING");
        await params.prisma.$transaction([
          params.prisma.worker.update({
            where: { id: row.id },
            data: {
              status: effectiveStatus,
              activeTaskCount: activeCount,
              cpuLoadPercent,
              memoryUsageMb,
              lastHeartbeatAt: new Date(),
            },
          }),
          params.prisma.workerHeartbeat.create({
            data: {
              workerId: row.id,
              status: effectiveStatus,
              activeTaskCount: activeCount,
              cpuLoadPercent,
              memoryUsageMb,
              sequence: seq,
            },
          }),
        ]);
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "Heartbeat persistence failed");
    }
  };

  const timer = setInterval(() => {
    void beat();
  }, env.WORKER_HEARTBEAT_INTERVAL_MS);

  return {
    stop: () => clearInterval(timer),
    beatNow: beat,
  };
}
