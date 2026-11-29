import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { hasPermission, type PermissionCode, type UserRole } from "@dojs/shared";
import { env } from "../config/env";
import { prisma } from "../db/prisma";
import { AppError } from "../utils/errors";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      workerId?: string;
    }
  }
}

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function signAccessToken(user: AuthenticatedUser): string {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name, role: user.role },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions["expiresIn"] },
  );
}

export function signRefreshToken(userId: string): string {
  return jwt.sign(
    { sub: userId, jti: crypto.randomUUID() },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions["expiresIn"] },
  );
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication token is required");
  }

  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as {
      sub: string;
      email: string;
      name: string;
      role: UserRole;
    };
    const dbUser = await prisma.user.findUnique({
      where: { id: decoded.sub },
      include: { role: true },
    });
    if (!dbUser || !dbUser.isActive) {
      throw new AppError(401, "UNAUTHORIZED", "User session is inactive");
    }
    req.user = {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role.name,
    };
    next();
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, "INVALID_TOKEN", "Invalid or expired access token");
  }
}

export function requirePermission(permission: PermissionCode) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    if (!hasPermission(req.user.role, permission)) {
      throw new AppError(403, "FORBIDDEN", `Missing required permission: ${permission}`);
    }
    next();
  };
}

export async function requireWorkerAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const rawToken =
    (typeof req.headers["x-worker-token"] === "string" ? req.headers["x-worker-token"] : undefined) ??
    (req.headers.authorization?.startsWith("Worker ") ? req.headers.authorization.slice(7) : undefined);

  if (!rawToken) {
    throw new AppError(401, "WORKER_UNAUTHORIZED", "Worker authentication token required");
  }

  const workerId = req.params.id;
  if (!workerId || typeof workerId !== "string") {
    throw new AppError(400, "BAD_REQUEST", "Worker ID parameter required");
  }

  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker || worker.authTokenHash !== hashToken(rawToken)) {
    throw new AppError(401, "WORKER_UNAUTHORIZED", "Invalid worker credentials");
  }

  req.workerId = worker.id;
  next();
}
