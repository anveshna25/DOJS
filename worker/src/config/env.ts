import crypto from "crypto";
import os from "os";
import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  API_BASE_URL: z.string().default("http://localhost:4000/api/v1"),
  WORKER_REGISTRATION_SECRET: z.string().default("dojs-dev-worker-secret"),
  WORKER_NAME: z.string().optional(),
  WORKER_CAPABILITIES: z
    .string()
    .default(
      "fetch_data,process_sales,process_customer,merge_data,generate_pdf,send_report,invoice_batch,video_thumbnail,data_sync,http_webhook,noop",
    ),
  WORKER_QUEUES: z.string().default("default,reports,notifications,pdf-render"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(1000).default(3000),
  WORKER_POLL_FALLBACK_INTERVAL_MS: z.coerce.number().int().min(300).default(1500),
});

const parsed = envSchema.parse(process.env);

export const env = {
  ...parsed,
  workerCode: parsed.WORKER_NAME?.trim() || `worker-${crypto.randomBytes(2).toString("hex")}`,
  hostname: os.hostname(),
  capabilities: parsed.WORKER_CAPABILITIES.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  queues: parsed.WORKER_QUEUES.split(",")
    .map((s) => s.trim())
    .filter(Boolean),
};
