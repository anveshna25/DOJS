import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { createJobSchema, updateJobSchema } from "@dojs/shared";
import { prisma } from "../../db/prisma";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { triggerStandaloneJobExecution } from "../../services/executionLauncher";
import { recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const jobsRouter = Router();
jobsRouter.use(requireAuth);

function makeSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72);
}

jobsRouter.get("/", requirePermission("jobs:read"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const queueName = typeof req.query.queueName === "string" ? req.query.queueName : undefined;
  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;

  const where: Prisma.JobWhereInput = {
    ...(status ? { status: status as Prisma.EnumJobStatusFilter } : {}),
    ...(queueName ? { queueName } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { slug: { contains: search, mode: "insensitive" } },
            { handler: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const jobs = await prisma.job.findMany({
    where,
    include: {
      _count: { select: { executions: true, schedules: true, tasks: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  ok(res, jobs);
});

jobsRouter.post("/", requirePermission("jobs:write"), async (req, res) => {
  const body = createJobSchema.parse(req.body);
  const slug = body.slug ?? `${makeSlug(body.name)}-${Date.now().toString(36).slice(-4)}`;

  const job = await prisma.job.create({
    data: {
      name: body.name,
      slug,
      description: body.description,
      handler: body.handler,
      queueName: body.queueName,
      priority: body.priority,
      payloadJson: body.payload as Prisma.InputJsonValue,
      retryPolicyJson: body.retryPolicy as Prisma.InputJsonValue,
      timeoutMs: body.timeoutMs,
      leaseDurationMs: body.leaseDurationMs,
      idempotencyKey: body.idempotencyKey ?? null,
      status: body.status,
      createdById: req.user!.id,
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "JOB_CREATED",
    resourceType: "JOB",
    resourceId: job.id,
    details: { slug: job.slug, handler: job.handler },
    ipAddress: req.ip,
  });

  ok(res, job, undefined, 201);
});

jobsRouter.get("/:id", requirePermission("jobs:read"), async (req, res) => {
  const job = await prisma.job.findUnique({
    where: { id: String(req.params.id) },
    include: {
      tasks: true,
      schedules: true,
      executions: {
        orderBy: { createdAt: "desc" },
        take: 15,
      },
    },
  });
  if (!job) throw new AppError(404, "JOB_NOT_FOUND", "Job not found");
  ok(res, job);
});

jobsRouter.patch("/:id", requirePermission("jobs:write"), async (req, res) => {
  const body = updateJobSchema.parse(req.body);
  const updated = await prisma.job.update({
    where: { id: String(req.params.id) },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.handler !== undefined ? { handler: body.handler } : {}),
      ...(body.queueName !== undefined ? { queueName: body.queueName } : {}),
      ...(body.priority !== undefined ? { priority: body.priority } : {}),
      ...(body.payload !== undefined ? { payloadJson: body.payload as Prisma.InputJsonValue } : {}),
      ...(body.retryPolicy !== undefined
        ? { retryPolicyJson: body.retryPolicy as Prisma.InputJsonValue }
        : {}),
      ...(body.timeoutMs !== undefined ? { timeoutMs: body.timeoutMs } : {}),
      ...(body.leaseDurationMs !== undefined ? { leaseDurationMs: body.leaseDurationMs } : {}),
      ...(body.idempotencyKey !== undefined ? { idempotencyKey: body.idempotencyKey } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "JOB_UPDATED",
    resourceType: "JOB",
    resourceId: updated.id,
    details: { slug: updated.slug, status: updated.status },
    ipAddress: req.ip,
  });

  ok(res, updated);
});

jobsRouter.delete("/:id", requirePermission("jobs:write"), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.job.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, "JOB_NOT_FOUND", "Job not found");

  await prisma.job.delete({ where: { id } });
  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "JOB_DELETED",
    resourceType: "JOB",
    resourceId: id,
    details: { slug: existing.slug },
    ipAddress: req.ip,
  });
  ok(res, { deleted: true });
});

jobsRouter.post("/:id/run", requirePermission("jobs:trigger"), async (req, res) => {
  const payloadOverride =
    req.body?.payload && typeof req.body.payload === "object" ? req.body.payload : undefined;
  const delayMs = typeof req.body?.delayMs === "number" ? req.body.delayMs : 0;

  const execution = await triggerStandaloneJobExecution({
    jobId: String(req.params.id),
    triggerSource: "MANUAL",
    triggeredById: req.user!.id,
    payloadOverride,
    delayMs,
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "JOB_RUN_TRIGGERED",
    resourceType: "EXECUTION",
    resourceId: execution.id,
    details: { jobId: req.params.id, executionCode: execution.executionCode },
    ipAddress: req.ip,
  });

  ok(res, execution, undefined, 201);
});
