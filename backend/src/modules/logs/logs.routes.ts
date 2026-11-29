import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { ok } from "../../utils/errors";

export const logsRouter = Router();
logsRouter.use(requireAuth);

logsRouter.get("/", requirePermission("logs:read"), async (req, res) => {
  const level = typeof req.query.level === "string" ? req.query.level : undefined;
  const executionId = typeof req.query.executionId === "string" ? req.query.executionId : undefined;
  const workerId = typeof req.query.workerId === "string" ? req.query.workerId : undefined;
  const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
  const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));
  const page = Math.max(1, Number(req.query.page ?? 1));

  const where: Prisma.ExecutionLogWhereInput = {
    ...(level && level !== "ALL" ? { level: level as Prisma.EnumLogLevelFilter } : {}),
    ...(executionId ? { workflowExecutionId: executionId } : {}),
    ...(workerId ? { workerId } : {}),
    ...(search ? { message: { contains: search, mode: "insensitive" } } : {}),
  };

  const [total, items] = await Promise.all([
    prisma.executionLog.count({ where }),
    prisma.executionLog.findMany({
      where,
      include: {
        worker: { select: { id: true, workerCode: true } },
        taskRun: { select: { id: true, taskKey: true, handler: true } },
        workflowExecution: { select: { id: true, executionCode: true } },
      },
      orderBy: { timestamp: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  ok(res, items, { page, limit, total });
});
