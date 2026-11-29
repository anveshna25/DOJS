import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { systemSettingsUpdateSchema } from "@dojs/shared";
import { checkDatabaseHealth, prisma } from "../../db/prisma";
import { checkRedisHealth } from "../../events/redis";
import { requireAuth, requirePermission } from "../../middleware/auth";
import { recordAuditLog } from "../../utils/audit";
import { ok } from "../../utils/errors";

export const adminRouter = Router();

const DEFAULT_SETTINGS = {
  heartbeatTimeoutMs: 15000,
  defaultLeaseDurationMs: 30000,
  watchdogIntervalMs: 2000,
  reconcileIntervalMs: 5000,
  defaultMaxAttempts: 3,
};

adminRouter.get("/health", async (_req, res) => {
  const [database, redis] = await Promise.all([checkDatabaseHealth(), checkRedisHealth()]);
  const healthy = database;
  res.status(healthy ? 200 : 503).json({
    ok: healthy,
    data: {
      service: "dojs-backend",
      status: database && redis ? "healthy" : database ? "degraded-redis" : "unhealthy",
      postgres: database,
      redis,
      timestamp: new Date().toISOString(),
    },
  });
});

adminRouter.get("/settings", requireAuth, requirePermission("analytics:read"), async (_req, res) => {
  const rows = await prisma.systemSetting.findMany();
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    merged[row.key] = row.valueJson;
  }
  ok(res, merged);
});

adminRouter.patch("/settings", requireAuth, requirePermission("settings:manage"), async (req, res) => {
  const body = systemSettingsUpdateSchema.parse(req.body);
  const entries = Object.entries(body).filter(([, v]) => v !== undefined);

  await prisma.$transaction(
    entries.map(([key, value]) =>
      prisma.systemSetting.upsert({
        where: { key },
        update: { valueJson: value as Prisma.InputJsonValue },
        create: {
          key,
          valueJson: value as Prisma.InputJsonValue,
          description: `Runtime setting ${key}`,
        },
      }),
    ),
  );

  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "SETTINGS_UPDATED",
    resourceType: "SYSTEM_SETTING",
    details: body as Record<string, unknown>,
    ipAddress: req.ip,
  });

  const rows = await prisma.systemSetting.findMany();
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) merged[row.key] = row.valueJson;
  ok(res, merged);
});
