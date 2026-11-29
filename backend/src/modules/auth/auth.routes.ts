import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getPermissionsForRole, loginSchema } from "@dojs/shared";
import { env } from "../../config/env";
import { prisma } from "../../db/prisma";
import {
  hashToken,
  requireAuth,
  signAccessToken,
  signRefreshToken,
} from "../../middleware/auth";
import { recordAuditLog } from "../../utils/audit";
import { AppError, ok } from "../../utils/errors";

export const authRouter = Router();

authRouter.post("/login", async (req, res) => {
  const body = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({
    where: { email: body.email.toLowerCase() },
    include: { role: true },
  });

  if (!user || !user.isActive) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const valid = await bcrypt.compare(body.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const authUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role.name,
  };
  const accessToken = signAccessToken(authUser);
  const refreshToken = signRefreshToken(user.id);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await prisma.$transaction([
    prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt,
      },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    }),
  ]);

  await recordAuditLog({
    actorUserId: user.id,
    action: "USER_LOGIN",
    resourceType: "USER",
    resourceId: user.id,
    ipAddress: req.ip,
  });

  ok(res, {
    accessToken,
    refreshToken,
    user: {
      ...authUser,
      permissions: getPermissionsForRole(user.role.name),
    },
  });
});

authRouter.post("/refresh", async (req, res) => {
  const token = req.body?.refreshToken;
  if (typeof token !== "string" || !token) {
    throw new AppError(400, "MISSING_REFRESH_TOKEN", "Refresh token is required");
  }

  try {
    jwt.verify(token, env.JWT_REFRESH_SECRET);
  } catch {
    throw new AppError(401, "INVALID_REFRESH_TOKEN", "Refresh token expired or invalid");
  }

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { role: true } } },
  });

  if (!stored || stored.revokedAt || stored.expiresAt < new Date() || !stored.user.isActive) {
    throw new AppError(401, "REVOKED_REFRESH_TOKEN", "Refresh token is revoked or expired");
  }

  const authUser = {
    id: stored.user.id,
    email: stored.user.email,
    name: stored.user.name,
    role: stored.user.role.name,
  };
  const nextAccessToken = signAccessToken(authUser);
  const nextRefreshToken = signRefreshToken(stored.user.id);

  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    }),
    prisma.refreshToken.create({
      data: {
        userId: stored.user.id,
        tokenHash: hashToken(nextRefreshToken),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    }),
  ]);

  ok(res, {
    accessToken: nextAccessToken,
    refreshToken: nextRefreshToken,
    user: {
      ...authUser,
      permissions: getPermissionsForRole(authUser.role),
    },
  });
});

authRouter.post("/logout", requireAuth, async (req, res) => {
  const token = req.body?.refreshToken;
  if (typeof token === "string" && token) {
    await prisma.refreshToken.updateMany({
      where: { tokenHash: hashToken(token), userId: req.user!.id },
      data: { revokedAt: new Date() },
    });
  }
  await recordAuditLog({
    actorUserId: req.user!.id,
    action: "USER_LOGOUT",
    resourceType: "USER",
    resourceId: req.user!.id,
    ipAddress: req.ip,
  });
  ok(res, { loggedOut: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  ok(res, {
    ...req.user!,
    permissions: getPermissionsForRole(req.user!.role),
  });
});
