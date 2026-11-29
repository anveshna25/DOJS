import { z } from "zod";
import {
  DEPENDENCY_CONDITIONS,
  JOB_STATUSES,
  MISFIRE_POLICIES,
  QUEUE_NAMES,
  SCHEDULE_TYPES,
  USER_ROLES,
} from "./enums";

export const retryPolicySchema = z.object({
  maxAttempts: z.number().int().min(1).max(20).default(3),
  backoffType: z.enum(["EXPONENTIAL", "FIXED"]).default("EXPONENTIAL"),
  baseDelayMs: z.number().int().min(100).max(300000).default(2000),
  maxDelayMs: z.number().int().min(500).max(3600000).default(60000),
});

export type RetryPolicy = z.infer<typeof retryPolicySchema>;

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  password: z.string().min(8).max(128),
  role: z.enum(USER_ROLES),
});

export const updateUserSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  role: z.enum(USER_ROLES).optional(),
  isActive: z.boolean().optional(),
});

export const createJobSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-_]{1,80}$/)
    .optional(),
  description: z.string().max(1000).optional(),
  handler: z.string().min(2).max(80),
  queueName: z.enum(QUEUE_NAMES).default("default"),
  priority: z.number().int().min(1).max(100).default(50),
  payload: z.record(z.string(), z.unknown()).default({}),
  retryPolicy: retryPolicySchema.default({}),
  timeoutMs: z.number().int().min(1000).max(3600000).default(30000),
  leaseDurationMs: z.number().int().min(2000).max(300000).default(15000),
  idempotencyKey: z.string().max(180).optional().nullable(),
  status: z.enum(JOB_STATUSES).default("ACTIVE"),
});

export const updateJobSchema = createJobSchema.partial();

export const workflowNodeInputSchema = z.object({
  nodeKey: z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  label: z.string().min(1).max(120),
  handler: z.string().min(2).max(80),
  queueName: z.enum(QUEUE_NAMES).default("default"),
  priority: z.number().int().min(1).max(100).default(50),
  configPayload: z.record(z.string(), z.unknown()).default({}),
  retryPolicy: retryPolicySchema.default({}),
  timeoutMs: z.number().int().min(1000).max(3600000).default(30000),
  leaseDurationMs: z.number().int().min(2000).max(300000).default(15000),
  positionX: z.number().default(0),
  positionY: z.number().default(0),
});

export const workflowEdgeInputSchema = z.object({
  upstreamKey: z.string().min(1),
  downstreamKey: z.string().min(1),
  condition: z.enum(DEPENDENCY_CONDITIONS).default("ON_SUCCESS"),
});

export const createWorkflowSchema = z.object({
  name: z.string().min(2).max(140),
  slug: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-_]{1,90}$/)
    .optional(),
  description: z.string().max(2000).optional(),
  isActive: z.boolean().default(true),
  nodes: z.array(workflowNodeInputSchema).min(1),
  edges: z.array(workflowEdgeInputSchema).default([]),
});

export const updateWorkflowSchema = z.object({
  name: z.string().min(2).max(140).optional(),
  description: z.string().max(2000).optional(),
  isActive: z.boolean().optional(),
  nodes: z.array(workflowNodeInputSchema).min(1).optional(),
  edges: z.array(workflowEdgeInputSchema).optional(),
});

export const triggerWorkflowSchema = z.object({
  inputPayload: z.record(z.string(), z.unknown()).default({}),
  delayMs: z.number().int().min(0).max(86400000).optional(),
});

export const createScheduleSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  targetType: z.enum(["WORKFLOW", "JOB"]),
  workflowId: z.string().uuid().optional().nullable(),
  jobId: z.string().uuid().optional().nullable(),
  scheduleType: z.enum(SCHEDULE_TYPES),
  cronExpression: z.string().max(100).optional().nullable(),
  timezone: z.string().min(1).max(64).default("UTC"),
  runAt: z.string().datetime().optional().nullable(),
  misfirePolicy: z.enum(MISFIRE_POLICIES).default("RUN_ONCE"),
  payloadOverride: z.record(z.string(), z.unknown()).default({}),
});

export const updateScheduleSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(1000).optional(),
  cronExpression: z.string().max(100).optional().nullable(),
  timezone: z.string().min(1).max(64).optional(),
  runAt: z.string().datetime().optional().nullable(),
  status: z.enum(["ACTIVE", "PAUSED"]).optional(),
  misfirePolicy: z.enum(MISFIRE_POLICIES).optional(),
  payloadOverride: z.record(z.string(), z.unknown()).optional(),
});

export const registerWorkerSchema = z.object({
  workerCode: z.string().min(3).max(80),
  hostname: z.string().min(1).max(120),
  pid: z.number().int().positive(),
  version: z.string().default("0.1.0"),
  capabilities: z.array(z.string()).min(1),
  queues: z.array(z.string()).min(1),
  concurrency: z.number().int().min(1).max(64).default(4),
});

export const workerHeartbeatSchema = z.object({
  status: z.enum(["ONLINE", "BUSY", "DRAINING"]),
  activeTaskCount: z.number().int().min(0),
  cpuLoadPercent: z.number().min(0).max(100),
  memoryUsageMb: z.number().min(0),
  sequence: z.number().int().min(1),
});

export const systemSettingsUpdateSchema = z.object({
  heartbeatTimeoutMs: z.number().int().min(3000).max(120000).optional(),
  defaultLeaseDurationMs: z.number().int().min(3000).max(600000).optional(),
  watchdogIntervalMs: z.number().int().min(500).max(30000).optional(),
  reconcileIntervalMs: z.number().int().min(1000).max(60000).optional(),
  defaultMaxAttempts: z.number().int().min(1).max(15).optional(),
});
