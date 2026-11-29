# DOJS Database Schema

PostgreSQL is the single authoritative data store for orchestration, scheduling, execution telemetry, dead letters, and administrative governance. All migrations live in `backend/prisma/migrations/`.

## Entity Groups

### Identity and Access Control

- **roles**: Named roles (`ADMIN`, `OPERATOR`, `VIEWER`).
- **permissions** & **role_permissions**: Fine-grained capability codes (`jobs:read`, `jobs:write`, `workflows:trigger`, `dlq:replay`, `workers:drain`, `users:manage`, `settings:manage`).
- **users**: Operator accounts with salted `bcryptjs` password hashes, role assignment, active flag, and last login timestamp.
- **refresh_tokens**: Hashed rotating refresh tokens with expiration and revocation timestamps.

### Orchestration Definitions

- **jobs**: Standalone or reusable job definitions holding handler name, queue name, priority, default JSON payload, retry policy (`maxAttempts`, `backoffType`, `baseDelayMs`, `maxDelayMs`), timeout, lease duration, optional idempotency key, and lifecycle status.
- **tasks**: Reusable task templates that can run under standalone jobs or be linked to workflow DAG nodes.
- **workflows**: Named multi-stage DAG workflows with slug, active toggle, and pointer to `latestVersion`.
- **workflow_versions**: Immutable versioned snapshots storing React Flow visual graph layout, structural SHA-256 `dagHash`, and publish timestamp.
- **workflow_nodes**: Individual task nodes belonging to a `workflow_version` (unique `(workflowVersionId, nodeKey)`), carrying handler name, queue, priority, retry settings, timeout, lease window, and canvas coordinates.
- **task_dependencies**: Directed edges `(workflowVersionId, upstreamNodeId -> downstreamNodeId)` with edge condition (`ON_SUCCESS`, `ON_FAILURE`, `ON_ALWAYS`).

### Scheduling and Execution Runtime

- **schedules**: `IMMEDIATE`, `DELAYED`, and `CRON` schedules referencing a target workflow or job, storing cron expressions, IANA timezone strings, next/last run timestamps, and misfire policy (`SKIP`, `RUN_ONCE`).
- **workflow_executions**: Concrete execution instances (`executionCode`, trigger source `MANUAL | CRON | DELAYED | API | REPLAY`, overall status, input payload, shared run context JSON, timing metrics).
- **task_runs**: Materialized unit of schedulable work within a `WorkflowExecution`. Holds state machine status (`PENDING`, `READY`, `QUEUED`, `RUNNING`, `RETRYING`, `SUCCEEDED`, `FAILED`, `DEAD_LETTER`, `CANCELLED`, `SKIPPED`), monotonic `fencingToken`, attempt counters, idempotency key, upstream/produced JSON payloads, and next retry timestamp (`nextRunAt`).
- **task_leases**: Lease ownership records tied to `(taskRunId, workerId, fencingToken)` tracking `ACTIVE`, `RELEASED`, `EXPIRED`, and `SUPERSEDED` states alongside `acquiredAt`, `lastRenewedAt`, and `expiresAt`.
- **task_attempts**: Immutable per-attempt ledger capturing start/end timestamps, worker ID, fencing token, outcome, error class (`RETRYABLE`, `NON_RETRYABLE`, `LEASE_EXPIRED`, `TIMEOUT`), and duration.
- **execution_logs**: Chronological structured logs attached to execution, task run, worker, attempt number, level, event type, and JSON metadata.

### Fleet, Recovery and Governance

- **workers**: Registered worker identities (`workerCode`, hostname, PID, capability list, subscribed queues, concurrency limit, active task counter, telemetry load metrics, `ONLINE | BUSY | DRAINING | OFFLINE` status, auth token hash).
- **worker_heartbeats**: Append-only heartbeat stream used for fleet cadence visualization and missed-beat diagnostics.
- **dead_letter_records**: Durable record for tasks that exceeded retries or hit non-retryable failures, storing payload snapshot, stack/error metadata, status (`UNRESOLVED`, `REPLAYED`, `DISCARDED`), and replay linkage.
- **audit_logs**: Append-only security log tracking mutations across users, roles, jobs, workflows, schedules, workers, settings, and DLQ operations.
- **system_settings**: Runtime key/value configuration rows (heartbeat timeout, lease duration, watchdog interval, reconciliation interval).

## Critical State Invariants

1. Every `TaskRun` claim increments `TaskRun.fencingToken` atomically inside the claiming transaction and writes the identical token into both `TaskLease` and `TaskAttempt`.
2. Completion or failure submissions compare the submitted `fencingToken` against `TaskRun.fencingToken` and verify `TaskLease.status = 'ACTIVE'`. Outdated workers receive `409 STALE_LEASE_REJECTED` and an `AuditLog`/telemetry event is recorded.
3. No cyclic graph can be saved as a `WorkflowVersion`: topological validation rejects cycles before database insertion.
4. `DeadLetterRecord` rows are never overwritten; replays create a new attempt/execution linked back via `replayExecutionId` and update DLQ status to `REPLAYED`.
