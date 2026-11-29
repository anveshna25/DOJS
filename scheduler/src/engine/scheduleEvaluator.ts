import crypto from "crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { CronExpressionParser } from "cron-parser";
import type { DispatchFn, PublishFn } from "../dispatch/redisDispatch";
import { logger } from "../config/logger";

export async function evaluateDueSchedules(
  prisma: PrismaClient,
  dispatch: DispatchFn,
  publish: PublishFn,
): Promise<number> {
  const now = new Date();
  const dueSchedules = await prisma.schedule.findMany({
    where: {
      status: "ACTIVE",
      nextRunAt: { lte: now },
    },
    take: 25,
  });

  let fired = 0;

  for (const sched of dueSchedules) {
    let nextRunAt: Date | null = null;
    let nextStatus: "ACTIVE" | "COMPLETED" = "ACTIVE";

    if (sched.scheduleType === "DELAYED") {
      nextStatus = "COMPLETED";
      nextRunAt = null;
    } else if (sched.scheduleType === "CRON" && sched.cronExpression) {
      try {
        const interval = CronExpressionParser.parse(sched.cronExpression, {
          tz: sched.timezone || "UTC",
          currentDate: now,
        });
        nextRunAt = interval.next().toDate();
      } catch (err) {
        logger.error({ scheduleId: sched.id, err: (err as Error).message }, "Invalid cron schedule skipped");
        continue;
      }
    }

    const claimed = await prisma.schedule.updateMany({
      where: { id: sched.id, status: "ACTIVE", nextRunAt: sched.nextRunAt },
      data: {
        lastRunAt: now,
        nextRunAt,
        status: nextStatus,
      },
    });
    if (claimed.count !== 1) continue;

    const triggerSource = sched.scheduleType === "CRON" ? "CRON" : "DELAYED";
    const payload = (sched.payloadOverrideJson as Record<string, unknown>) ?? {};
    const executionCode = `run_${crypto.randomBytes(3).toString("hex")}`;

    if (sched.targetType === "WORKFLOW" && sched.workflowId) {
      const wf = await prisma.workflow.findUnique({
        where: { id: sched.workflowId },
        include: {
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            include: { nodes: true, dependencies: true },
          },
        },
      });
      const version = wf?.versions[0];
      if (!wf || !wf.isActive || !version || version.nodes.length === 0) continue;

      const inDegree = new Map<string, number>();
      for (const n of version.nodes) inDegree.set(n.id, 0);
      for (const d of version.dependencies) {
        inDegree.set(d.downstreamNodeId, (inDegree.get(d.downstreamNodeId) ?? 0) + 1);
      }

      const created = await prisma.$transaction(async (tx) => {
        const exec = await tx.workflowExecution.create({
          data: {
            executionCode,
            workflowId: wf.id,
            workflowVersionId: version.id,
            scheduleId: sched.id,
            triggerSource,
            status: "RUNNING",
            inputPayloadJson: payload as Prisma.InputJsonValue,
            startedAt: now,
          },
        });
        const roots = [];
        for (const node of version.nodes) {
          const isRoot = (inDegree.get(node.id) ?? 0) === 0;
          const retryObj = (node.retryPolicyJson as Record<string, unknown>) ?? {};
          const maxAttempts = typeof retryObj.maxAttempts === "number" ? retryObj.maxAttempts : 3;
          const tr = await tx.taskRun.create({
            data: {
              workflowExecutionId: exec.id,
              workflowNodeId: node.id,
              taskId: node.taskId,
              taskKey: node.nodeKey,
              label: node.label,
              handler: node.handler,
              queueName: node.queueName,
              priority: node.priority,
              status: isRoot ? "READY" : "PENDING",
              maxAttempts,
              retryPolicyJson: node.retryPolicyJson as Prisma.InputJsonValue,
              timeoutMs: node.timeoutMs,
              leaseDurationMs: node.leaseDurationMs,
              idempotencyKey: `${exec.id}:${node.nodeKey}`,
              inputPayloadJson: {
                ...((node.configPayloadJson as Record<string, unknown>) ?? {}),
                ...payload,
              } as Prisma.InputJsonValue,
              nextRunAt: isRoot ? now : null,
              queuedAt: isRoot ? now : null,
            },
          });
          if (isRoot) roots.push(tr);
        }
        return { exec, roots };
      });

      for (const root of created.roots) {
        await dispatch({
          taskRunId: root.id,
          queueName: root.queueName,
          priority: root.priority,
          attemptCount: 0,
        });
      }
      await publish({
        type: "execution:updated",
        payload: {
          executionId: created.exec.id,
          executionCode: created.exec.executionCode,
          status: "RUNNING",
          durationMs: null,
          updatedAt: now.toISOString(),
        },
      });
      fired++;
    } else if (sched.targetType === "JOB" && sched.jobId) {
      const job = await prisma.job.findUnique({ where: { id: sched.jobId } });
      if (!job || job.status !== "ACTIVE") continue;
      const retryObj = (job.retryPolicyJson as Record<string, unknown>) ?? {};
      const maxAttempts = typeof retryObj.maxAttempts === "number" ? retryObj.maxAttempts : 3;

      const created = await prisma.$transaction(async (tx) => {
        const exec = await tx.workflowExecution.create({
          data: {
            executionCode,
            jobId: job.id,
            scheduleId: sched.id,
            triggerSource,
            status: "RUNNING",
            inputPayloadJson: payload as Prisma.InputJsonValue,
            startedAt: now,
          },
        });
        const tr = await tx.taskRun.create({
          data: {
            workflowExecutionId: exec.id,
            taskKey: job.slug,
            label: job.name,
            handler: job.handler,
            queueName: job.queueName,
            priority: job.priority,
            status: "READY",
            maxAttempts,
            retryPolicyJson: job.retryPolicyJson as Prisma.InputJsonValue,
            timeoutMs: job.timeoutMs,
            leaseDurationMs: job.leaseDurationMs,
            idempotencyKey: `${exec.id}:${job.slug}`,
            inputPayloadJson: {
              ...((job.payloadJson as Record<string, unknown>) ?? {}),
              ...payload,
            } as Prisma.InputJsonValue,
            nextRunAt: now,
            queuedAt: now,
          },
        });
        return { exec, tr };
      });

      await dispatch({
        taskRunId: created.tr.id,
        queueName: created.tr.queueName,
        priority: created.tr.priority,
        attemptCount: 0,
      });
      await publish({
        type: "execution:updated",
        payload: {
          executionId: created.exec.id,
          executionCode: created.exec.executionCode,
          status: "RUNNING",
          durationMs: null,
          updatedAt: now.toISOString(),
        },
      });
      fired++;
    }
  }

  return fired;
}
