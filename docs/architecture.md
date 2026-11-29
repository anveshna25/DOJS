# DOJS System Architecture

DOJS separates control plane management, persistent state storage, DAG scheduling, and task execution across discrete runtime boundaries. This document defines each subsystem's boundaries, data flow, and failure behavior.

## Topology Overview

```
                     +----------------------------+
                     |    Frontend Control Plane  |
                     |  React 19 + React Flow +   |
                     |   TanStack Query + WS      |
                     +-------------+--------------+
                                   |
                       HTTPS REST  |  Socket.IO
                                   v
                     +----------------------------+
                     |      Express API Server    |
                     | /api/v1/* + RBAC + Zod +   |
                     |    OpenAPI + WS Bridge     |
                     +------+------------+--------+
                            |            |
        Prisma SQL          |            |  Redis Pub/Sub
                            v            v
+----------------------------------+    +-------------------------------+
|        PostgreSQL (17+)          |    |          Redis (7+)           |
| Authoritative state: jobs, DAGs, |    | BullMQ dispatch queues +      |
| tasks, runs, leases, attempts,   |    | dojs:events pub/sub channels  |
| heartbeats, DLQ, logs, audit     |    +-------+---------------+-------+
+-----+----------------------+-----+            ^               ^
      ^                      ^                  |               |
      | Prisma / SQL         | Transactional    | Enqueue       | Consume
      | Poll + Reconcile     | FOR UPDATE       | Notify        | (wake-up)
      |                      | SKIP LOCKED      |               |
+-----+----------------------+-----+    +-------+---------------+-------+
|        Scheduler Service         |    |   Independent Worker Fleet    |
| DAG evaluation, cron schedules,  |    | worker-alpha, worker-beta ... |
| retry timers, lease watchdog,    |    | Heartbeats, task handlers,    |
| Redis state reconciler           |    | lease renewal, log streaming  |
+----------------------------------+    +-------------------------------+
```

## Component Responsibilities

### 1. Backend API (`backend/`)

The Express 5 server serves `/api/v1` REST routes and owns Socket.IO connections for browser clients:

- Issues and verifies short-lived JWT access tokens plus rotating refresh tokens for human operators (`ADMIN`, `OPERATOR`, `VIEWER`).
- Registers worker nodes and verifies signed worker session tokens.
- Validates all incoming payloads via Zod schemas exported from `@dojs/shared`.
- Triggers workflow executions by creating an immutable `WorkflowExecution` record, materializing `TaskRun` records for every node in the active `WorkflowVersion`, marking root tasks (in-degree zero) as `READY`, publishing wake-up events, and writing an `AuditLog` entry.
- Subscribes to the Redis `dojs:events` channel and forwards execution, task, worker, lease, retry, log, and DLQ events to connected Socket.IO clients.

### 2. Scheduler Process (`scheduler/`)

The scheduler runs as an independent Node.js process decoupled from HTTP request lifecycles:

- **DAG Evaluator**: Checks `RUNNING` executions, evaluates `TaskDependency` edges for `PENDING` downstream `TaskRun` records, promotes tasks whose upstream predecessors satisfy dependency conditions (`ON_SUCCESS`, `ON_FAILURE`, `ON_ALWAYS`) to `READY` (or `SKIPPED` when unreachable), and finalizes `WorkflowExecution` states when no non-terminal tasks remain.
- **Schedule Evaluator**: Scans `ACTIVE` schedules (`DELAYED` and `CRON` using IANA timezones via `cron-parser`). Atomically advances `nextRunAt` and creates `WorkflowExecution` records when due timestamps arrive.
- **Dispatcher & Reconciler**: Enqueues `READY` or due `RETRYING` tasks onto BullMQ queues (`default`, `reports`, `notifications`, `pdf-render`). When Redis reconnects after downtime or on startup, scans PostgreSQL for undispatched `READY` or due `RETRYING` tasks and restores BullMQ entries without duplicating work.
- **Watchdog**: Detects workers whose `lastHeartbeatAt` exceeded `HEARTBEAT_TIMEOUT_MS`, transitions them to `OFFLINE`, expires any `ACTIVE` `TaskLease` whose `expiresAt` has passed, closes open `TaskAttempt` records with `LEASE_EXPIRED`, and either transitions `TaskRun` to `RETRYING` with exponential backoff or routes exhausted tasks to `DeadLetterRecord`.

### 3. Independent Worker Processes (`worker/`)

Multiple worker processes run independently using `WORKER_NAME`, `WORKER_CAPABILITIES`, and `WORKER_QUEUES`:

- Registers on startup, receives a `workerId` and auth token, and emits periodic heartbeats recording active tasks, CPU estimate, and memory usage.
- Listens to BullMQ worker wake-up notifications and runs a slower PostgreSQL fallback poll loop (`WORKER_POLL_FALLBACK_INTERVAL_MS`) so execution continues cleanly even if Redis pub/sub notifications are delayed or Redis restarts.
- Claims work atomically in PostgreSQL using `FOR UPDATE SKIP LOCKED` filtered by matching capabilities, queue name, priority ordering, `READY` or due `RETRYING` status, and active concurrency headroom.
- Extends leases periodically while executing long handlers, streams `ExecutionLog` rows, and submits final completion or failure under fencing token verification (`fencingToken` must match current `TaskRun.fencingToken` and lease must still be `ACTIVE`).

### 4. Future Rust Migration Path

Scheduler scheduling/watchdog loops and worker runtime internals depend solely on PostgreSQL state machines, JSON payloads, and Redis message formats. Future Rust services built with Axum, Tokio, and SQLx can take over DAG evaluation, lease watching, or task execution incrementally while keeping PostgreSQL migrations, REST `/api/v1` contracts, and the React control plane intact.
