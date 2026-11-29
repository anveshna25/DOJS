import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  SCHEDULER_POLL_INTERVAL_MS: z.coerce.number().int().min(200).default(1000),
  SCHEDULER_WATCHDOG_INTERVAL_MS: z.coerce.number().int().min(500).default(2000),
  SCHEDULER_RECONCILE_INTERVAL_MS: z.coerce.number().int().min(1000).default(5000),
  HEARTBEAT_TIMEOUT_MS: z.coerce.number().int().min(2000).default(15000),
  DEFAULT_LEASE_DURATION_MS: z.coerce.number().int().min(2000).default(30000),
});

export const env = envSchema.parse(process.env);
