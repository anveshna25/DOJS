export const USER_ROLES = ["ADMIN", "OPERATOR", "VIEWER"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PERMISSIONS = [
  "jobs:read",
  "jobs:write",
  "jobs:trigger",
  "workflows:read",
  "workflows:write",
  "workflows:trigger",
  "schedules:read",
  "schedules:write",
  "executions:read",
  "executions:control",
  "workers:read",
  "workers:control",
  "dlq:read",
  "dlq:replay",
  "analytics:read",
  "logs:read",
  "audit:read",
  "users:manage",
  "settings:manage",
] as const;
export type PermissionCode = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSION_MAP: Record<UserRole, readonly PermissionCode[]> = {
  ADMIN: PERMISSIONS,
  OPERATOR: [
    "jobs:read",
    "jobs:write",
    "jobs:trigger",
    "workflows:read",
    "workflows:write",
    "workflows:trigger",
    "schedules:read",
    "schedules:write",
    "executions:read",
    "executions:control",
    "workers:read",
    "workers:control",
    "dlq:read",
    "dlq:replay",
    "analytics:read",
    "logs:read",
    "audit:read",
  ],
  VIEWER: [
    "jobs:read",
    "workflows:read",
    "schedules:read",
    "executions:read",
    "workers:read",
    "dlq:read",
    "analytics:read",
    "logs:read",
  ],
};

export const JOB_STATUSES = ["ACTIVE", "PAUSED", "ARCHIVED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const DEPENDENCY_CONDITIONS = ["ON_SUCCESS", "ON_FAILURE", "ON_ALWAYS"] as const;
export type DependencyCondition = (typeof DEPENDENCY_CONDITIONS)[number];

export const SCHEDULE_TYPES = ["IMMEDIATE", "DELAYED", "CRON"] as const;
export type ScheduleType = (typeof SCHEDULE_TYPES)[number];

export const SCHEDULE_STATUSES = ["ACTIVE", "PAUSED", "COMPLETED"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const MISFIRE_POLICIES = ["SKIP", "RUN_ONCE"] as const;
export type MisfirePolicy = (typeof MISFIRE_POLICIES)[number];

export const WORKFLOW_EXECUTION_STATUSES = [
  "PENDING",
  "RUNNING",
  "RETRYING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "DEAD_LETTER",
] as const;
export type WorkflowExecutionStatus = (typeof WORKFLOW_EXECUTION_STATUSES)[number];

export const TASK_RUN_STATUSES = [
  "PENDING",
  "READY",
  "QUEUED",
  "RUNNING",
  "RETRYING",
  "SUCCEEDED",
  "FAILED",
  "DEAD_LETTER",
  "CANCELLED",
  "SKIPPED",
] as const;
export type TaskRunStatus = (typeof TASK_RUN_STATUSES)[number];

export const TERMINAL_TASK_STATUSES: ReadonlySet<TaskRunStatus> = new Set([
  "SUCCEEDED",
  "FAILED",
  "DEAD_LETTER",
  "CANCELLED",
  "SKIPPED",
]);

export const WORKER_STATUSES = ["ONLINE", "BUSY", "DRAINING", "OFFLINE"] as const;
export type WorkerStatus = (typeof WORKER_STATUSES)[number];

export const LEASE_STATUSES = ["ACTIVE", "RELEASED", "EXPIRED", "SUPERSEDED"] as const;
export type LeaseStatus = (typeof LEASE_STATUSES)[number];

export const ATTEMPT_STATUSES = [
  "RUNNING",
  "SUCCEEDED",
  "FAILED",
  "LEASE_EXPIRED",
  "TIMED_OUT",
  "CANCELLED",
] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const FAILURE_CLASSES = [
  "RETRYABLE",
  "NON_RETRYABLE",
  "LEASE_EXPIRED",
  "TIMEOUT",
] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

export const DLQ_STATUSES = ["UNRESOLVED", "REPLAYED", "DISCARDED"] as const;
export type DlqStatus = (typeof DLQ_STATUSES)[number];

export const TRIGGER_SOURCES = ["MANUAL", "CRON", "DELAYED", "API", "REPLAY"] as const;
export type TriggerSource = (typeof TRIGGER_SOURCES)[number];

export const LOG_LEVELS = ["DEBUG", "INFO", "WARN", "ERROR"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const QUEUE_NAMES = ["default", "reports", "notifications", "pdf-render"] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

export const HANDLER_CATALOG = [
  {
    key: "fetch_data",
    label: "Fetch Data",
    description: "Extracts sales and customer source records from upstream data stores.",
    defaultQueue: "reports",
    defaultTimeoutMs: 30000,
    defaultLeaseMs: 15000,
  },
  {
    key: "process_sales",
    label: "Process Sales Data",
    description: "Computes revenue totals, regional breakdowns, and margin metrics.",
    defaultQueue: "reports",
    defaultTimeoutMs: 45000,
    defaultLeaseMs: 15000,
  },
  {
    key: "process_customer",
    label: "Process Customer Data",
    description: "Aggregates retention cohorts, churn rates, and customer tier segments.",
    defaultQueue: "reports",
    defaultTimeoutMs: 45000,
    defaultLeaseMs: 15000,
  },
  {
    key: "merge_data",
    label: "Merge Data",
    description: "Joins sales and customer summaries using schema-validated keys.",
    defaultQueue: "reports",
    defaultTimeoutMs: 30000,
    defaultLeaseMs: 15000,
  },
  {
    key: "generate_pdf",
    label: "Generate PDF",
    description: "Renders a valid binary PDF report document and writes artifact checksum metadata.",
    defaultQueue: "pdf-render",
    defaultTimeoutMs: 60000,
    defaultLeaseMs: 20000,
  },
  {
    key: "send_report",
    label: "Send Report",
    description: "Delivers generated report notifications and records traceable delivery receipts.",
    defaultQueue: "notifications",
    defaultTimeoutMs: 30000,
    defaultLeaseMs: 15000,
  },
  {
    key: "invoice_batch",
    label: "Invoice Batch",
    description: "Generates monthly customer billing statements cleanly and idempotently.",
    defaultQueue: "default",
    defaultTimeoutMs: 45000,
    defaultLeaseMs: 15000,
  },
  {
    key: "video_thumbnail",
    label: "Video Thumbnail",
    description: "Extracts video keyframe previews across worker media slots.",
    defaultQueue: "default",
    defaultTimeoutMs: 45000,
    defaultLeaseMs: 15000,
  },
  {
    key: "data_sync",
    label: "Third-Party Data Sync",
    description: "Synchronizes external webhook payloads into PostgreSQL checkpoints.",
    defaultQueue: "default",
    defaultTimeoutMs: 30000,
    defaultLeaseMs: 15000,
  },
  {
    key: "http_webhook",
    label: "HTTP Webhook",
    description: "Dispatches structured webhook POST callbacks with retry safety.",
    defaultQueue: "notifications",
    defaultTimeoutMs: 20000,
    defaultLeaseMs: 15000,
  },
  {
    key: "noop",
    label: "No-op / Diagnostics",
    description: "Deterministic verification handler supporting sleep and failure flags.",
    defaultQueue: "default",
    defaultTimeoutMs: 30000,
    defaultLeaseMs: 15000,
  },
] as const;

export type HandlerKey = (typeof HANDLER_CATALOG)[number]["key"];
