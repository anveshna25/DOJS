import { Router } from "express";
import bcrypt from "bcryptjs";
import { createUserSchema, updateUserSchema } from "@dojs/shared";
import { prisma } from "../../db/prisma";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const usersRouter = Router();

usersRouter.get("/users", requireAuth, requirePermission("users:manage"), async (_req, res) => {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    include: { role: true },
  });
  ok(
    res,
    users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role.name,
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
    })),
  );
});

usersRouter.post("/users", requireAuth, requirePermission("users:manage"), async (req, res) => {
  const body = createUserSchema.parse(req.body);
  const role = await prisma.role.findUnique({ where: { name: body.role } });
  if (!role) throw new AppError(400, "INVALID_ROLE", "Role does not exist");

  const passwordHash = await bcrypt.hash(body.password, 10);
  const created = await prisma.user.create({
    data: {
      email: body.email.toLowerCase(),
      name: body.name,
      passwordHash,
      roleId: role.id,
    },
    include: { role: true },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "USER_CREATED",
    resourceType: "USER",
    resourceId: created.id,
    details: { email: created.email, role: created.role.name },
    ipAddress: req.ip,
  });

  ok(
    res,
    {
      id: created.id,
      email: created.email,
      name: created.name,
      role: created.role.name,
      isActive: created.isActive,
      createdAt: created.createdAt,
    },
    undefined,
    201,
  );
});

usersRouter.patch("/users/:id", requireAuth, requirePermission("users:manage"), async (req, res) => {
  const body = updateUserSchema.parse(req.body);
  let roleId: string | undefined;
  if (body.role) {
    const role = await prisma.role.findUnique({ where: { name: body.role } });
    if (!role) throw new AppError(400, "INVALID_ROLE", "Role does not exist");
    roleId = role.id;
  }

  const updated = await prisma.user.update({
    where: { id: String(req.params.id) },
    data: {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(roleId !== undefined ? { roleId } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    },
    include: { role: true },
  });

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "USER_UPDATED",
    resourceType: "USER",
    resourceId: updated.id,
    details: body as Record<string, unknown>,
    ipAddress: req.ip,
  });

  ok(res, {
    id: updated.id,
    email: updated.email,
    name: updated.name,
    role: updated.role.name,
    isActive: updated.isActive,
    lastLoginAt: updated.lastLoginAt,
    createdAt: updated.createdAt,
  });
});

usersRouter.get("/roles", requireAuth, requirePermission("users:manage"), async (_req, res) => {
  const roles = await prisma.role.findMany({
    include: { permissions: { include: { permission: true } } },
    orderBy: { name: "asc" },
  });
  ok(
    res,
    roles.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      permissions: r.permissions.map((p) => p.permission.code),
    })),
  );
});

usersRouter.get("/audit-logs", requireAuth, requirePermission("audit:read"), async (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50)));
  const page = Math.max(1, Number(req.query.page ?? 1));
  const resourceType = typeof req.query.resourceType === "string" ? req.query.resourceType : undefined;

  const where = resourceType ? { resourceType } : {};
  const [total, items] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: {
        actorUser: { select: { id: true, email: true, name: true } },
        actorWorker: { select: { id: true, workerCode: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  ok(res, items, { page, limit, total });
});
