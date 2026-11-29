import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { CronExpressionParser } from "cron-parser";
import { createScheduleSchema, updateScheduleSchema } from "@dojs/shared";
import { prisma } from "../../db/prisma";
import { requireAuth, requirePermission } from "../../middleware/auth";
import {
  triggerStandaloneJobExecution,
  triggerWorkflowExecution,
} from "../../services/executionLauncher";
import { recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const schedulesRouter = Router();
schedulesRouter.use(requireAuth);

function computeNextRunAt(params: {
  scheduleType: "IMMEDIATE" | "DELAYED" | "CRON";
  cronExpression?: string | null;
  timezone: string;
  runAt?: string | Date | null;
}): Date | null {
  const now = new Date();
  if (params.scheduleType === "IMMEDIATE") {
    return now;
  }
  if (params.scheduleType === "DELAYED") {
    if (!params.runAt) {
      throw new AppError(400, "MISSING_RUN_AT", "Delayed schedule requires runAt timestamp");
    }
    return new Date(params.runAt);
  }
  if (!params.cronExpression) {
    throw new AppError(400, "MISSING_CRON", "Cron schedule requires cronExpression");
  }
  try {
    const interval = CronExpressionParser.parse(params.cronExpression, {
      tz: params.timezone || "UTC",
      currentDate: now,
    });
    return interval.next().toDate();
  } catch (err) {
    throw new AppError(400, "INVALID_CRON", `Invalid cron or timezone: ${(err as Error).message}`);
  }
}

export function previewCronRuns(cronExpression: string, timezone: string, count = 5): string[] {
  const interval = CronExpressionParser.parse(cronExpression, { tz: timezone || "UTC" });
  return interval.take(count).map((d) => d.toDate().toISOString());
}

schedulesRouter.get("/", requirePermission("schedules:read"), async (_req, res) => {
  const schedules = await prisma.schedule.findMany({
    include: {
      workflow: { select: { id: true, name: true, slug: true } },
      job: { select: { id: true, name: true, slug: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const enriched = schedules.map((s) => {
    let upcomingRuns: string[] = [];
    if (s.scheduleType === "CRON" && s.cronExpression) {
      try {
        upcomingRuns = previewCronRuns(s.cronExpression, s.timezone, 3);
      } catch {
        upcomingRuns = [];
      }
    }
    return { ...s, upcomingRuns };
  });

  ok(res, enriched);
});

schedulesRouter.post("/preview", requirePermission("schedules:read"), (req, res) => {
  const cronExpression = String(req.body?.cronExpression ?? "");
  const timezone = String(req.body?.timezone ?? "UTC");
  try {
    const upcomingRuns = previewCronRuns(cronExpression, timezone, 5);
    ok(res, { valid: true, upcomingRuns });
  } catch (err) {
    throw new AppError(400, "INVALID_CRON", `Invalid cron expression: ${(err as Error).message}`);
  }
});

schedulesRouter.post("/", requirePermission("schedules:write"), async (req, res) => {
  const body = createScheduleSchema.parse(req.body);
  if (body.targetType === "WORKFLOW" && !body.workflowId) {
    throw new AppError(400, "MISSING_WORKFLOW", "workflowId is required when targetType=WORKFLOW");
  }
  if (body.targetType === "JOB" && !body.jobId) {
    throw new AppError(400, "MISSING_JOB", "jobId is required when targetType=JOB");
  }

  const nextRunAt = computeNextRunAt({
    scheduleType: body.scheduleType,
    cronExpression: body.cronExpression,
    timezone: body.timezone,
    runAt: body.runAt,
  });

  const created = await prisma.schedule.create({
    data: {
      name: body.name,
      description: body.description,
      targetType: body.targetType,
      workflowId: body.targetType === "WORKFLOW" ? body.workflowId : null,
      jobId: body.targetType === "JOB" ? body.jobId : null,
      scheduleType: body.scheduleType,
      cronExpression: body.cronExpression ?? null,
      timezone: body.timezone,
      runAt: body.runAt ? new Date(body.runAt) : null,
      nextRunAt: body.scheduleType === "IMMEDIATE" ? null : nextRunAt,
      status: body.scheduleType === "IMMEDIATE" ? "COMPLETED" : "ACTIVE",
      misfirePolicy: body.misfirePolicy,
      payloadOverrideJson: body.payloadOverride as Prisma.InputJsonValue,
      createdById: req.user!.id,
    },
  });

  if (body.scheduleType === "IMMEDIATE") {
    if (created.targetType === "WORKFLOW" && created.workflowId) {
      await triggerWorkflowExecution({
        workflowId: created.workflowId,
        triggerSource: "MANUAL",
        triggeredById: req.user!.id,
        scheduleId: created.id,
        inputPayload: body.payloadOverride,
      });
    } else if (created.jobId) {
      await triggerStandaloneJobExecution({
        jobId: created.jobId,
        triggerSource: "MANUAL",
        triggeredById: req.user!.id,
        scheduleId: created.id,
        payloadOverride: body.payloadOverride,
      });
    }
    await prisma.schedule.update({
      where: { id: created.id },
      data: { lastRunAt: new Date() },
    });
  }

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "SCHEDULE_CREATED",
    resourceType: "SCHEDULE",
    resourceId: created.id,
    details: { scheduleType: created.scheduleType, cronExpression: created.cronExpression },
    ipAddress: req.ip,
  });

  ok(res, created, undefined, 201);
});

schedulesRouter.patch("/:id", requirePermission("schedules:write"), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.schedule.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");

  const body = updateScheduleSchema.parse(req.body);
  const nextCron = body.cronExpression !== undefined ? body.cronExpression : existing.cronExpression;
  const nextTz = body.timezone ?? existing.timezone;
  const nextRunAt =
    existing.scheduleType === "IMMEDIATE"
      ? existing.nextRunAt
      : computeNextRunAt({
          scheduleType: existing.scheduleType,
          cronExpression: nextCron,
          timezone: nextTz,
          runAt: body.runAt !== undefined ? body.runAt : existing.runAt,
        });

  const updated = await prisma.schedule.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.cronExpression !== undefined ? { cronExpression: body.cronExpression } : {}),
      ...(body.timezone !== undefined ? { timezone: body.timezone } : {}),
      ...(body.runAt !== undefined ? { runAt: body.runAt ? new Date(body.runAt) : null } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(body.misfirePolicy !== undefined ? { misfirePolicy: body.misfirePolicy } : {}),
      ...(body.payloadOverride !== undefined
        ? { payloadOverrideJson: body.payloadOverride as Prisma.InputJsonValue }
        : {}),
      nextRunAt,
    },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "SCHEDULE_UPDATED",
    resourceType: "SCHEDULE",
    resourceId: updated.id,
    details: { status: updated.status },
    ipAddress: req.ip,
  });

  ok(res, updated);
});

schedulesRouter.delete("/:id", requirePermission("schedules:write"), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.schedule.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");
  await prisma.schedule.delete({ where: { id } });
  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "SCHEDULE_DELETED",
    resourceType: "SCHEDULE",
    resourceId: id,
    ipAddress: req.ip,
  });
  ok(res, { deleted: true });
});

schedulesRouter.post("/:id/trigger-now", requirePermission("workflows:trigger"), async (req, res) => {
  const id = String(req.params.id);
  const schedule = await prisma.schedule.findUnique({ where: { id } });
  if (!schedule) throw new AppError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");

  const payload = (schedule.payloadOverrideJson as Record<string, unknown>) ?? {};
  const execution =
    schedule.targetType === "WORKFLOW" && schedule.workflowId
      ? await triggerWorkflowExecution({
          workflowId: schedule.workflowId,
          triggerSource: "MANUAL",
          triggeredById: req.user!.id,
          scheduleId: schedule.id,
          inputPayload: payload,
        })
      : schedule.jobId
        ? await triggerStandaloneJobExecution({
            jobId: schedule.jobId,
            triggerSource: "MANUAL",
            triggeredById: req.user!.id,
            scheduleId: schedule.id,
            payloadOverride: payload,
          })
        : null;

  if (!execution) throw new AppError(400, "INVALID_TARGET", "Schedule has no target workflow or job");

  await prisma.schedule.update({
    where: { id: schedule.id },
    data: { lastRunAt: new Date() },
  });

  ok(res, execution, undefined, 201);
});
