import { env } from "../config/env";
import { logger } from "../config/logger";

export interface WorkerIdentity {
  workerId: string;
  workerCode: string;
  workerToken: string;
}

export async function registerWorkerWithRetry(maxWaitMs = 30000): Promise<WorkerIdentity> {
  const deadline = Date.now() + maxWaitMs;

  while (true) {
    try {
      const resp = await fetch(`${env.API_BASE_URL}/workers/register`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-worker-secret": env.WORKER_REGISTRATION_SECRET,
        },
        body: JSON.stringify({
          workerCode: env.workerCode,
          hostname: env.hostname,
          pid: process.pid,
          version: "0.1.0",
          capabilities: env.capabilities,
          queues: env.queues,
          concurrency: env.WORKER_CONCURRENCY,
        }),
      });

      const body = (await resp.json()) as {
        ok: boolean;
        data?: WorkerIdentity;
        error?: { message?: string };
      };
      if (!resp.ok || !body.ok || !body.data) {
        throw new Error(body.error?.message || `HTTP ${resp.status}`);
      }
      logger.info({ workerId: body.data.workerId, workerCode: body.data.workerCode }, "Registered with DOJS control plane");
      return body.data;
    } catch (err) {
      if (Date.now() > deadline) {
        throw new Error(`Failed to register worker ${env.workerCode}: ${(err as Error).message}`);
      }
      logger.warn({ err: (err as Error).message }, "Waiting for backend API to register worker...");
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

export async function deregisterWorker(identity: WorkerIdentity): Promise<void> {
  try {
    await fetch(`${env.API_BASE_URL}/workers/${identity.workerId}/deregister`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-worker-token": identity.workerToken,
      },
    });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "Failed HTTP deregister on shutdown");
  }
}
