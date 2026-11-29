import crypto from "crypto";
import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { registerWorkerSchema, workerHeartbeatSchema } from "@dojs/shared";
import { env } from "../../config/env";
import { prisma } from "../../db/prisma";
import { publishRealtimeEvent } from "../../events/redis";
import {
  hashToken,
  requireAuth,
  requirePermission,
  requireWorkerAuth,
} from "../../middleware/auth";
import { recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const workersRouter = Router();

workersRouter.post("/register", async (req, res) => {
  const secret = req.headers["x-worker-secret"];
  if (secret !== env.WORKER_REGISTRATION_SECRET) {
    throw new AppError(401, "INVALID_WORKER_SECRET", "Invalid worker registration secret");
  }

  const body = registerWorkerSchema.parse(req.body);
  const rawToken = crypto.randomBytes(32).toString("hex");
  const authTokenHash = hashToken(rawToken);
  const now = new Date();

  const worker = await prisma.worker.upsert({
    where: { workerCode: body.workerCode },
    update: {
      hostname: body.hostname,
      pid: body.pid,
      version: body.version,
      capabilitiesJson: body.capabilities as Prisma.InputJsonValue,
      queuesJson: body.queues as Prisma.InputJsonValue,
      concurrency: body.concurrency,
      status: "ONLINE",
      authTokenHash,
      activeTaskCount: 0,
      lastHeartbeatAt: now,
      deregisteredAt: null,
    },
    create: {
      workerCode: body.workerCode,
      hostname: body.hostname,
      pid: body.pid,
      version: body.version,
      capabilitiesJson: body.capabilities as Prisma.InputJsonValue,
      queuesJson: body.queues as Prisma.InputJsonValue,
      concurrency: body.concurrency,
      status: "ONLINE",
      authTokenHash,
      lastHeartbeatAt: now,
    },
  });

  await prisma.workerHeartbeat.create({
    data: {
      workerId: worker.id,
      status: "ONLINE",
      activeTaskCount: 0,
      cpuLoadPercent: 0,
      memoryUsageMb: 0,
      sequence: 1,
      recordedAt: now,
    },
  });

  await publishRealtimeEvent({
    type: "worker:status",
    payload: {
      workerId: worker.id,
      workerCode: worker.workerCode,
      status: "ONLINE",
      reason: "Worker registered",
      updatedAt: now.toISOString(),
    },
  });

  await recordAuditLog({
    actorWorkerId: worker.id,
    action: "WORKER_REGISTERED",
    resourceType: "WORKER",
    resourceId: worker.id,
    details: { workerCode: worker.workerCode, hostname: worker.hostname, pid: worker.pid },
    ipAddress: req.ip,
  });

  ok(res, { workerId: worker.id, workerCode: worker.workerCode, workerToken: rawToken }, undefined, 201);
});

workersRouter.post("/:id/heartbeat", requireWorkerAuth, async (req, res) => {
  const body = workerHeartbeatSchema.parse(req.body);
  const id = String(req.params.id);
  const now = new Date();

  const current = await prisma.worker.findUnique({ where: { id } });
  if (!current) throw new AppError(404, "WORKER_NOT_FOUND", "Worker not found");

  const nextStatus = current.status === "DRAINING" ? "DRAINING" : body.status;

  await prisma.$transaction([
    prisma.worker.update({
      where: { id },
      data: {
        status: nextStatus,
        activeTaskCount: body.activeTaskCount,
        cpuLoadPercent: body.cpuLoadPercent,
        memoryUsageMb: body.memoryUsageMb,
        lastHeartbeatAt: now,
      },
    }),
    prisma.workerHeartbeat.create({
      data: {
        workerId: id,
        status: nextStatus,
        activeTaskCount: body.activeTaskCount,
        cpuLoadPercent: body.cpuLoadPercent,
        memoryUsageMb: body.memoryUsageMb,
        sequence: body.sequence,
        recordedAt: now,
      },
    }),
  ]);

  await publishRealtimeEvent({
    type: "worker:heartbeat",
    payload: {
      workerId: current.id,
      workerCode: current.workerCode,
      status: nextStatus,
      activeTaskCount: body.activeTaskCount,
      cpuLoadPercent: body.cpuLoadPercent,
      memoryUsageMb: body.memoryUsageMb,
      recordedAt: now.toISOString(),
    },
  });

  ok(res, { status: nextStatus, acknowledgedAt: now.toISOString() });
});

workersRouter.post("/:id/deregister", requireWorkerAuth, async (req, res) => {
  const id = String(req.params.id);
  const now = new Date();
  const worker = await prisma.worker.update({
    where: { id },
    data: { status: "OFFLINE", activeTaskCount: 0, deregisteredAt: now },
  });

  await publishRealtimeEvent({
    type: "worker:status",
    payload: {
      workerId: worker.id,
      workerCode: worker.workerCode,
      status: "OFFLINE",
      reason: "Graceful deregistration",
      updatedAt: now.toISOString(),
    },
  });

  ok(res, { offline: true });
});

workersRouter.get("/", requireAuth, requirePermission("workers:read"), async (_req, res) => {
  const twoMinsAgo = new Date(Date.now() - 2 * 60 * 1000);
  const workers = await prisma.worker.findMany({
    orderBy: [{ status: "asc" }, { registeredAt: "desc" }],
    include: {
      leases: {
        where: { status: "ACTIVE" },
        include: {
          taskRun: { select: { id: true, taskKey: true, label: true, workflowExecutionId: true } },
        },
      },
      heartbeats: {
        where: { recordedAt: { gte: twoMinsAgo } },
        orderBy: { recordedAt: "asc" },
        take: 40,
      },
    },
  });
  ok(res, workers);
});

workersRouter.get("/leases", requireAuth, requirePermission("workers:read"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const leases = await prisma.taskLease.findMany({
    where: status ? { status: status as Prisma.EnumLeaseStatusFilter } : {},
    include: {
      worker: { select: { id: true, workerCode: true, status: true } },
      taskRun: {
        select: {
          id: true,
          taskKey: true,
          handler: true,
          status: true,
          workflowExecution: { select: { id: true, executionCode: true } },
        },
      },
    },
    orderBy: { acquiredAt: "desc" },
    take: 100,
  });
  ok(res, leases);
});

workersRouter.get("/:id", requireAuth, requirePermission("workers:read"), async (req, res) => {
  const id = String(req.params.id);
  const worker = await prisma.worker.findFirst({
    where: {
      OR: [
        { id: /^[0-9a-f-]{36}$/i.test(id) ? id : "00000000-0000-0000-0000-000000000000" },
        { workerCode: id },
      ],
    },
    include: {
      heartbeats: {
        orderBy: { recordedAt: "desc" },
        take: 60,
      },
      leases: {
        orderBy: { acquiredAt: "desc" },
        take: 40,
        include: {
          taskRun: {
            select: {
              id: true,
              taskKey: true,
              label: true,
              handler: true,
              status: true,
              workflowExecutionId: true,
            },
          },
        },
      },
      attempts: {
        orderBy: { startedAt: "desc" },
        take: 40,
        include: {
          taskRun: {
            select: {
              id: true,
              taskKey: true,
              workflowExecution: { select: { id: true, executionCode: true } },
            },
          },
        },
      },
    },
  });

  if (!worker) throw new AppError(404, "WORKER_NOT_FOUND", "Worker not found");
  ok(res, worker);
});

workersRouter.post("/:id/drain", requireAuth, requirePermission("workers:control"), async (req, res) => {
  const id = String(req.params.id);
  const worker = await prisma.worker.update({
    where: { id },
    data: { status: "DRAINING" },
  });

  await publishRealtimeEvent({
    type: "worker:status",
    payload: {
      workerId: worker.id,
      workerCode: worker.workerCode,
      status: "DRAINING",
      reason: `Drained by ${req.user!.email}`,
      updatedAt: new Date().toISOString(),
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "WORKER_DRAINED",
    resourceType: "WORKER",
    resourceId: id,
    ipAddress: req.ip,
  });
  ok(res, worker);
});

workersRouter.post("/:id/resume", requireAuth, requirePermission("workers:control"), async (req, res) => {
  const id = String(req.params.id);
  const worker = await prisma.worker.update({
    where: { id },
    data: { status: "ONLINE" },
  });

  await publishRealtimeEvent({
    type: "worker:status",
    payload: {
      workerId: worker.id,
      workerCode: worker.workerCode,
      status: "ONLINE",
      reason: `Resumed by ${req.user!.email}`,
      updatedAt: new Date().toISOString(),
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "WORKER_RESUMED",
    resourceType: "WORKER",
    resourceId: id,
    ipAddress: req.ip,
  });
  ok(res, worker);
});
