import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env";
import { openApiSpec } from "./docs/openapi";
import { errorHandler } from "./middleware/errorHandler";
import { adminRouter } from "./modules/admin/admin.routes";
import { analyticsRouter } from "./modules/analytics/analytics.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { dlqRouter } from "./modules/dlq/dlq.routes";
import { executionsRouter } from "./modules/executions/executions.routes";
import { jobsRouter } from "./modules/jobs/jobs.routes";
import { logsRouter } from "./modules/logs/logs.routes";
import { schedulesRouter } from "./modules/schedules/schedules.routes";
import { tasksRouter } from "./modules/tasks/tasks.routes";
import { usersRouter } from "./modules/users/users.routes";
import { workersRouter } from "./modules/workers/workers.routes";
import { workflowsRouter } from "./modules/workflows/workflows.routes";

export function createApp() {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "2mb" }));

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use("/api/v1", limiter);

  app.get("/api/v1/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use("/api/v1/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1", usersRouter);
  app.use("/api/v1/jobs", jobsRouter);
  app.use("/api/v1/tasks", tasksRouter);
  app.use("/api/v1/workflows", workflowsRouter);
  app.use("/api/v1/schedules", schedulesRouter);
  app.use("/api/v1/executions", executionsRouter);
  app.use("/api/v1/logs", logsRouter);
  app.use("/api/v1/dlq", dlqRouter);
  app.use("/api/v1/workers", workersRouter);
  app.use("/api/v1/analytics", analyticsRouter);
  app.use("/api/v1", adminRouter);

  app.use(errorHandler);
  return app;
}
