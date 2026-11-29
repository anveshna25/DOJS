import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { HANDLER_CATALOG } from "@dojs/shared";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { AppError, ok } from "../../utils/errors";

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

const createTaskSchema = z.object({
  jobId: z.string().uuid().optional().nullable(),
  name: z.string().min(2).max(120),
  key: z.string().min(2).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  description: z.string().max(1000).optional(),
  handler: z.string().min(2).max(80),
  queueName: z.string().default("default"),
  priority: z.number().int().min(1).max(100).default(50),
  payload: z.record(z.string(), z.unknown()).default({}),
  retryPolicy: z.record(z.string(), z.unknown()).default({ maxAttempts: 3, baseDelayMs: 2000 }),
  timeoutMs: z.number().int().min(1000).default(30000),
  leaseDurationMs: z.number().int().min(2000).default(15000),
});

tasksRouter.get("/handlers", requirePermission("jobs:read"), (_req, res) => {
  ok(res, HANDLER_CATALOG);
});

tasksRouter.get("/", requirePermission("executions:read"), async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const queueName = typeof req.query.queueName === "string" ? req.query.queueName : undefined;
  const handler = typeof req.query.handler === "string" ? req.query.handler : undefined;
  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
  const page = Math.max(1, Number(req.query.page ?? 1));

  const where: Prisma.TaskRunWhereInput = {
    ...(status ? { status: status as Prisma.EnumTaskRunStatusFilter } : {}),
    ...(queueName ? { queueName } : {}),
    ...(handler ? { handler } : {}),
    ...(search
      ? {
          OR: [
            { taskKey: { contains: search, mode: "insensitive" } },
            { label: { contains: search, mode: "insensitive" } },
            { handler: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, taskRuns, definitions] = await Promise.all([
    prisma.taskRun.count({ where }),
    prisma.taskRun.findMany({
      where,
      include: {
        workflowExecution: {
          select: {
            id: true,
            executionCode: true,
            workflow: { select: { id: true, name: true, slug: true } },
            job: { select: { id: true, name: true, slug: true } },
          },
        },
        attempts: {
          orderBy: { attemptNumber: "desc" },
          take: 1,
          include: { worker: { select: { id: true, workerCode: true } } },
        },
        leases: {
          where: { status: "ACTIVE" },
          take: 1,
          include: { worker: { select: { id: true, workerCode: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.task.findMany({ orderBy: { name: "asc" } }),
  ]);

  ok(res, { taskRuns, definitions }, { page, limit, total });
});

tasksRouter.post("/", requirePermission("jobs:write"), async (req, res) => {
  const body = createTaskSchema.parse(req.body);
  const task = await prisma.task.create({
    data: {
      jobId: body.jobId ?? null,
      name: body.name,
      key: body.key,
      description: body.description,
      handler: body.handler,
      queueName: body.queueName,
      priority: body.priority,
      payloadJson: body.payload as Prisma.InputJsonValue,
      retryPolicyJson: body.retryPolicy as Prisma.InputJsonValue,
      timeoutMs: body.timeoutMs,
      leaseDurationMs: body.leaseDurationMs,
    },
  });
  ok(res, task, undefined, 201);
});

tasksRouter.get("/:id", requirePermission("executions:read"), async (req, res) => {
  const id = String(req.params.id);
  const taskRun = await prisma.taskRun.findUnique({
    where: { id },
    include: {
      workflowExecution: {
        include: {
          workflow: true,
          job: true,
        },
      },
      attempts: {
        orderBy: { attemptNumber: "desc" },
        include: { worker: { select: { id: true, workerCode: true, hostname: true } } },
      },
      leases: {
        orderBy: { fencingToken: "desc" },
        include: { worker: { select: { id: true, workerCode: true } } },
      },
      logs: {
        orderBy: { timestamp: "asc" },
        take: 300,
        include: { worker: { select: { id: true, workerCode: true } } },
      },
      dlqRecord: true,
    },
  });

  if (taskRun) {
    ok(res, { kind: "taskRun", taskRun });
    return;
  }

  const taskDef = await prisma.task.findUnique({
    where: { id },
    include: { job: true, taskRuns: { orderBy: { createdAt: "desc" }, take: 20 } },
  });
  if (!taskDef) throw new AppError(404, "TASK_NOT_FOUND", "Task not found");
  ok(res, { kind: "taskDefinition", task: taskDef });
});
