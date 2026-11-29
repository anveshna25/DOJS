import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  CORS_ORIGIN: z.string().default("http://localhost:5174"),
  JWT_ACCESS_SECRET: z.string().min(16).default("dojs-dev-access-secret-key-min-32-chars"),
  JWT_REFRESH_SECRET: z.string().min(16).default("dojs-dev-refresh-secret-key-min-32-chars"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("4h"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),
  WORKER_REGISTRATION_SECRET: z.string().min(8).default("dojs-dev-worker-secret"),
});

export const env = envSchema.parse(process.env);
