import crypto from "crypto";
import { Router } from "express";
import type { Prisma } from "@prisma/client";
import {
  createWorkflowSchema,
  triggerWorkflowSchema,
  updateWorkflowSchema,
  validateDagGraph,
  workflowEdgeInputSchema,
  workflowNodeInputSchema,
} from "@dojs/shared";
import { z } from "zod";
import { prisma } from "../../db/prisma";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { triggerWorkflowExecution } from "../../services/executionLauncher";
import { recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const workflowsRouter = Router();
workflowsRouter.use(requireAuth);

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 75);
}

function hashDag(nodes: unknown, edges: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify({ nodes, edges })).digest("hex");
}

const validateDagBodySchema = z.object({
  nodes: z.array(workflowNodeInputSchema),
  edges: z.array(workflowEdgeInputSchema),
});

workflowsRouter.post("/validate-dag", requirePermission("workflows:read"), (req, res) => {
  const body = validateDagBodySchema.parse(req.body);
  const result = validateDagGraph(body.nodes, body.edges);
  ok(res, result);
});

workflowsRouter.get("/", requirePermission("workflows:read"), async (_req, res) => {
  const workflows = await prisma.workflow.findMany({
    include: {
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        include: {
          _count: { select: { nodes: true, dependencies: true } },
        },
      },
      _count: { select: { executions: true, schedules: true, versions: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  ok(res, workflows);
});

workflowsRouter.post("/", requirePermission("workflows:write"), async (req, res) => {
  const body = createWorkflowSchema.parse(req.body);
  const validation = validateDagGraph(body.nodes, body.edges);
  if (!validation.valid) {
    throw new AppError(400, "INVALID_DAG", validation.errors.join("; "), validation);
  }

  const slug = body.slug ?? `${slugify(body.name)}-${Date.now().toString(36).slice(-4)}`;
  const dagHash = hashDag(body.nodes, body.edges);

  const workflow = await prisma.$transaction(async (tx) => {
    const wf = await tx.workflow.create({
      data: {
        name: body.name,
        slug,
        description: body.description,
        isActive: body.isActive,
        latestVersion: 1,
        createdById: req.user!.id,
      },
    });

    const version = await tx.workflowVersion.create({
      data: {
        workflowId: wf.id,
        versionNumber: 1,
        definitionJson: { nodes: body.nodes, edges: body.edges } as Prisma.InputJsonValue,
        dagHash,
        createdById: req.user!.id,
      },
    });

    const nodeKeyToId = new Map<string, string>();
    for (const node of body.nodes) {
      const createdNode = await tx.workflowNode.create({
        data: {
          workflowVersionId: version.id,
          nodeKey: node.nodeKey,
          label: node.label,
          handler: node.handler,
          queueName: node.queueName,
          priority: node.priority,
          configPayloadJson: node.configPayload as Prisma.InputJsonValue,
          retryPolicyJson: node.retryPolicy as Prisma.InputJsonValue,
          timeoutMs: node.timeoutMs,
          leaseDurationMs: node.leaseDurationMs,
          positionX: node.positionX,
          positionY: node.positionY,
        },
      });
      nodeKeyToId.set(node.nodeKey, createdNode.id);
    }

    for (const edge of body.edges) {
      await tx.taskDependency.create({
        data: {
          workflowVersionId: version.id,
          upstreamNodeId: nodeKeyToId.get(edge.upstreamKey)!,
          downstreamNodeId: nodeKeyToId.get(edge.downstreamKey)!,
          condition: edge.condition,
        },
      });
    }

    return wf;
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "WORKFLOW_CREATED",
    resourceType: "WORKFLOW",
    resourceId: workflow.id,
    details: { slug: workflow.slug, nodes: body.nodes.length, edges: body.edges.length },
    ipAddress: req.ip,
  });

  ok(res, workflow, undefined, 201);
});

workflowsRouter.get("/:id", requirePermission("workflows:read"), async (req, res) => {
  const workflow = await prisma.workflow.findUnique({
    where: { id: String(req.params.id) },
    include: {
      versions: {
        orderBy: { versionNumber: "desc" },
        include: {
          nodes: { orderBy: { nodeKey: "asc" } },
          dependencies: true,
        },
      },
      schedules: true,
      executions: {
        orderBy: { createdAt: "desc" },
        take: 20,
      },
    },
  });
  if (!workflow) throw new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  ok(res, workflow);
});

workflowsRouter.patch("/:id", requirePermission("workflows:write"), async (req, res) => {
  const id = String(req.params.id);
  const body = updateWorkflowSchema.parse(req.body);
  const existing = await prisma.workflow.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");

  if (body.nodes) {
    const edges = body.edges ?? [];
    const validation = validateDagGraph(body.nodes, edges);
    if (!validation.valid) {
      throw new AppError(400, "INVALID_DAG", validation.errors.join("; "), validation);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    let nextVersionNumber = existing.latestVersion;
    if (body.nodes) {
      const edges = body.edges ?? [];
      nextVersionNumber += 1;
      const version = await tx.workflowVersion.create({
        data: {
          workflowId: existing.id,
          versionNumber: nextVersionNumber,
          definitionJson: { nodes: body.nodes, edges } as Prisma.InputJsonValue,
          dagHash: hashDag(body.nodes, edges),
          createdById: req.user!.id,
        },
      });

      const nodeKeyToId = new Map<string, string>();
      for (const node of body.nodes) {
        const createdNode = await tx.workflowNode.create({
          data: {
            workflowVersionId: version.id,
            nodeKey: node.nodeKey,
            label: node.label,
            handler: node.handler,
            queueName: node.queueName,
            priority: node.priority,
            configPayloadJson: node.configPayload as Prisma.InputJsonValue,
            retryPolicyJson: node.retryPolicy as Prisma.InputJsonValue,
            timeoutMs: node.timeoutMs,
            leaseDurationMs: node.leaseDurationMs,
            positionX: node.positionX,
            positionY: node.positionY,
          },
        });
        nodeKeyToId.set(node.nodeKey, createdNode.id);
      }

      for (const edge of edges) {
        await tx.taskDependency.create({
          data: {
            workflowVersionId: version.id,
            upstreamNodeId: nodeKeyToId.get(edge.upstreamKey)!,
            downstreamNodeId: nodeKeyToId.get(edge.downstreamKey)!,
            condition: edge.condition,
          },
        });
      }
    }

    return tx.workflow.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        latestVersion: nextVersionNumber,
      },
    });
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "WORKFLOW_UPDATED",
    resourceType: "WORKFLOW",
    resourceId: updated.id,
    details: { latestVersion: updated.latestVersion },
    ipAddress: req.ip,
  });

  ok(res, updated);
});

workflowsRouter.delete("/:id", requirePermission("workflows:write"), async (req, res) => {
  const id = String(req.params.id);
  const wf = await prisma.workflow.findUnique({ where: { id } });
  if (!wf) throw new AppError(404, "WORKFLOW_NOT_FOUND", "Workflow not found");
  await prisma.workflow.delete({ where: { id } });
  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "WORKFLOW_DELETED",
    resourceType: "WORKFLOW",
    resourceId: id,
    details: { slug: wf.slug },
    ipAddress: req.ip,
  });
  ok(res, { deleted: true });
});

workflowsRouter.post("/:id/trigger", requirePermission("workflows:trigger"), async (req, res) => {
  const body = triggerWorkflowSchema.parse(req.body ?? {});
  const execution = await triggerWorkflowExecution({
    workflowId: String(req.params.id),
    triggerSource: body.delayMs && body.delayMs > 0 ? "DELAYED" : "MANUAL",
    triggeredById: req.user!.id,
    inputPayload: body.inputPayload,
    delayMs: body.delayMs,
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "WORKFLOW_TRIGGERED",
    resourceType: "EXECUTION",
    resourceId: execution.id,
    details: { workflowId: req.params.id, executionCode: execution.executionCode },
    ipAddress: req.ip,
  });

  ok(res, execution, undefined, 201);
});
