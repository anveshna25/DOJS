import crypto from "crypto";
import type { Prisma, TriggerSource } from "@prisma/client";
import { validateDagGraph } from "@dojs/shared";
import { prisma } from "../db/prisma";
import { enqueueTaskDispatch, publishRealtimeEvent } from "../events/redis";
import { appendExecutionLog } from "../utils/audit";
import { AppError } from "../utils/errors";

export function makeExecutionCode(): string {
  return `run_${crypto.randomBytes(3).toString("hex")}`;
}

export async function triggerWorkflowExecution(params: {
  workflowId: string;
  triggerSource: TriggerSource;
  triggeredById?: string | null;
  scheduleId?: string | null;
  inputPayload?: Record<string, unknown>;
  delayMs?: number;
}) {
  const workflow = await prisma.workflow.findUnique({
    where: { id: params.workflowId },
    include: {
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        include: {
          nodes: true,
          dependencies: true,
        },
      },
    },
  });

  if (!workflow) {
    throw new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow does not exist");
  }
  if (!workflow.isActive) {
    throw new AppError(409, "WORKFLOW_INACTIVE", "Workflow is disabled");
  }
  const version = workflow.versions[0];
  if (!version || version.nodes.length === 0) {
    throw new AppError(400, "WORKFLOW_EMPTY", "Workflow has no published version nodes");
  }

  const nodeIdToKey = new Map(version.nodes.map((n) => [n.id, n.nodeKey]));
  const inDegree = new Map<string, number>();
  for (const n of version.nodes) inDegree.set(n.id, 0);
  for (const d of version.dependencies) {
    inDegree.set(d.downstreamNodeId, (inDegree.get(d.downstreamNodeId) ?? 0) + 1);
  }

  const dagCheck = validateDagGraph(
    version.nodes.map((n) => ({ nodeKey: n.nodeKey })),
    version.dependencies.map((d) => ({
      upstreamKey: nodeIdToKey.get(d.upstreamNodeId) ?? "",
      downstreamKey: nodeIdToKey.get(d.downstreamNodeId) ?? "",
      condition: d.condition,
    })),
  );
  if (!dagCheck.valid) {
    throw new AppError(400, "INVALID_DAG", `Workflow DAG invalid: ${dagCheck.errors.join("; ")}`);
  }

  const now = new Date();
  const delayMs = params.delayMs ?? 0;
  const runAt = delayMs > 0 ? new Date(now.getTime() + delayMs) : now;
  const executionCode = makeExecutionCode();

  const created = await prisma.$transaction(async (tx) => {
    const execution = await tx.workflowExecution.create({
      data: {
        executionCode,
        workflowId: workflow.id,
        workflowVersionId: version.id,
        scheduleId: params.scheduleId ?? null,
        triggerSource: params.triggerSource,
        triggeredById: params.triggeredById ?? null,
        status: delayMs > 0 ? "PENDING" : "RUNNING",
        inputPayloadJson: (params.inputPayload ?? {}) as Prisma.InputJsonValue,
        contextJson: {} as Prisma.InputJsonValue,
        startedAt: delayMs > 0 ? null : now,
      },
    });

    const createdTasks = [];
    for (const node of version.nodes) {
      const isRoot = (inDegree.get(node.id) ?? 0) === 0;
      const retryObj = (node.retryPolicyJson as Record<string, unknown>) ?? {};
      const maxAttempts = typeof retryObj.maxAttempts === "number" ? retryObj.maxAttempts : 3;
      const mergedInput = {
        ...((node.configPayloadJson as Record<string, unknown>) ?? {}),
        ...(params.inputPayload ?? {}),
      };

      const tr = await tx.taskRun.create({
        data: {
          workflowExecutionId: execution.id,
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
          idempotencyKey: `${execution.id}:${node.nodeKey}`,
          inputPayloadJson: mergedInput as Prisma.InputJsonValue,
          nextRunAt: isRoot ? runAt : null,
          queuedAt: isRoot ? now : null,
        },
      });
      createdTasks.push({ tr, isRoot });
    }

    return { execution, createdTasks };
  });

  await publishRealtimeEvent({
    type: "execution:updated",
    payload: {
      executionId: created.execution.id,
      executionCode: created.execution.executionCode,
      status: created.execution.status,
      durationMs: null,
      updatedAt: now.toISOString(),
    },
  });

  await appendExecutionLog({
    workflowExecutionId: created.execution.id,
    level: "INFO",
    eventType: "EXECUTION_CREATED",
    message: `Workflow '${workflow.slug}' v${version.versionNumber} triggered (${params.triggerSource})`,
    metadata: { executionCode: created.execution.executionCode, delayMs },
  });

  for (const item of created.createdTasks) {
    if (!item.isRoot) continue;
    await enqueueTaskDispatch({
      taskRunId: item.tr.id,
      queueName: item.tr.queueName,
      priority: item.tr.priority,
      attemptCount: 0,
      delayMs,
    });
    await publishRealtimeEvent({
      type: "task:updated",
      payload: {
        executionId: created.execution.id,
        taskRunId: item.tr.id,
        taskKey: item.tr.taskKey,
        status: item.tr.status,
        attemptCount: 0,
        fencingToken: 0,
        workerId: null,
        updatedAt: now.toISOString(),
      },
    });
  }

  return created.execution;
}

export async function triggerStandaloneJobExecution(params: {
  jobId: string;
  triggerSource: TriggerSource;
  triggeredById?: string | null;
  scheduleId?: string | null;
  payloadOverride?: Record<string, unknown>;
  delayMs?: number;
}) {
  const job = await prisma.job.findUnique({ where: { id: params.jobId } });
  if (!job) {
    throw new AppError(404, "JOB_NOT_FOUND", "Job definition not found");
  }
  if (job.status === "ARCHIVED") {
    throw new AppError(409, "JOB_ARCHIVED", "Archived jobs cannot be executed");
  }

  const now = new Date();
  const delayMs = params.delayMs ?? 0;
  const runAt = delayMs > 0 ? new Date(now.getTime() + delayMs) : now;
  const executionCode = makeExecutionCode();
  const retryObj = (job.retryPolicyJson as Record<string, unknown>) ?? {};
  const maxAttempts = typeof retryObj.maxAttempts === "number" ? retryObj.maxAttempts : 3;
  const mergedInput = {
    ...((job.payloadJson as Record<string, unknown>) ?? {}),
    ...(params.payloadOverride ?? {}),
  };

  const result = await prisma.$transaction(async (tx) => {
    const execution = await tx.workflowExecution.create({
      data: {
        executionCode,
        jobId: job.id,
        scheduleId: params.scheduleId ?? null,
        triggerSource: params.triggerSource,
        triggeredById: params.triggeredById ?? null,
        status: delayMs > 0 ? "PENDING" : "RUNNING",
        inputPayloadJson: mergedInput as Prisma.InputJsonValue,
        contextJson: {} as Prisma.InputJsonValue,
        startedAt: delayMs > 0 ? null : now,
      },
    });

    const taskRun = await tx.taskRun.create({
      data: {
        workflowExecutionId: execution.id,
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
        idempotencyKey: job.idempotencyKey ?? `${execution.id}:${job.slug}`,
        inputPayloadJson: mergedInput as Prisma.InputJsonValue,
        nextRunAt: runAt,
        queuedAt: now,
      },
    });

    return { execution, taskRun };
  });

  await enqueueTaskDispatch({
    taskRunId: result.taskRun.id,
    queueName: result.taskRun.queueName,
    priority: result.taskRun.priority,
    attemptCount: 0,
    delayMs,
  });

  await publishRealtimeEvent({
    type: "execution:updated",
    payload: {
      executionId: result.execution.id,
      executionCode: result.execution.executionCode,
      status: result.execution.status,
      durationMs: null,
      updatedAt: now.toISOString(),
    },
  });

  await appendExecutionLog({
    workflowExecutionId: result.execution.id,
    taskRunId: result.taskRun.id,
    level: "INFO",
    eventType: "JOB_TRIGGERED",
    message: `Standalone job '${job.slug}' queued (${params.triggerSource})`,
  });

  return result.execution;
}
