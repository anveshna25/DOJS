# DOJS Distributed Execution and Recovery Protocol

This specification defines how the independent Scheduler and Worker processes coordinate safely using PostgreSQL transactions and Redis/BullMQ queues without duplicate execution or split-brain state corruption.

## 1. DAG Resolution and Task Readiness

1. When a workflow executes, the API (or Scheduler on cron/delayed trigger) atomically creates a `WorkflowExecution` row and one `TaskRun` per `WorkflowNode` in the targeted `WorkflowVersion`.
2. Root nodes (nodes with zero incoming `TaskDependency` edges) are immediately initialized as `READY`. All dependent nodes start as `PENDING`.
3. Whenever a `TaskRun` transitions to a terminal state (`SUCCEEDED`, `FAILED`, `DEAD_LETTER`, `SKIPPED`, `CANCELLED`), the Scheduler evaluates downstream `PENDING` nodes:
   - An edge `ON_SUCCESS` is satisfied when upstream is `SUCCEEDED`.
   - An edge `ON_FAILURE` is satisfied when upstream is `FAILED` or `DEAD_LETTER`.
   - An edge `ON_ALWAYS` is satisfied when upstream enters any terminal state.
   - If all incoming edges of a `PENDING` node are satisfied, it promotes to `READY` and gets dispatched.
   - If an incoming edge becomes permanently unsatisfiable (e.g., an `ON_SUCCESS` upstream ended in `DEAD_LETTER`), the downstream node marks `SKIPPED`, propagating recursively until all remaining downstream nodes settle.

## 2. Atomic Claiming, Leases, and Fencing Tokens

To prevent two concurrent workers from running the same `TaskRun`:

1. **BullMQ as wake-up, PostgreSQL as lock**: Workers subscribe to BullMQ queues (`default`, `reports`, `notifications`, `pdf-render`) and run a configurable PostgreSQL fallback scan. Receiving a BullMQ job wakes the worker immediately with the target `taskRunId`.
2. **Transactional Claim**: Inside a PostgreSQL transaction:
   ```sql
   SELECT id, fencing_token, attempt_count, max_attempts
   FROM task_runs
   WHERE id = $taskRunId
     AND (status = 'READY' OR (status = 'RETRYING' AND next_run_at <= NOW()))
   FOR UPDATE SKIP LOCKED
   ```
   When running via fallback polling without a pre-supplied `taskRunId`, the query filters by `queue_name = ANY($workerQueues)` and `handler = ANY($workerCapabilities)` ordered by `priority DESC, created_at ASC LIMIT 1`.
3. **Lease Issuance**: Inside the same transaction:
   - `nextAttempt = taskRun.attemptCount + 1`
   - `nextFence = taskRun.fencingToken + 1`
   - Update `TaskRun`: `status = 'RUNNING'`, `attemptCount = nextAttempt`, `fencingToken = nextFence`, `startedAt = COALESCE(startedAt, NOW())`
   - Mark any older lease on this task as `SUPERSEDED`
   - Insert `TaskLease`: `workerId`, `fencingToken = nextFence`, `status = 'ACTIVE'`, `expiresAt = NOW() + leaseDurationMs`
   - Insert `TaskAttempt`: `attemptNumber = nextAttempt`, `fencingToken = nextFence`, `status = 'RUNNING'`
4. If the transaction finds no eligible row, the claim returns `null` without side effects.

## 3. Lease Renewal and Fencing Verification

- While executing a task handler, the worker renews its lease every `leaseDurationMs / 3` by updating `TaskLease.lastRenewedAt` and pushing `TaskLease.expiresAt` forward ONLY WHERE `fencingToken = myFence AND status = 'ACTIVE'`.
- If a GC pause, network partition, or crash prevents renewal, the Scheduler's Watchdog marks `TaskLease.status = 'EXPIRED'`, marks the open `TaskAttempt` as `LEASE_EXPIRED`, and either reschedules the `TaskRun` (`RETRYING`) or routes it to `DeadLetterRecord`.
- If the slow original worker later wakes up and attempts to report completion with `myFence`, the fenced update sees `TaskRun.fencingToken != myFence` or `TaskLease.status != 'ACTIVE'`, rejects the write with `STALE_LEASE_REJECTED`, records an `ExecutionLog` warning, and preserves consistency.

## 4. Retry Policy and Exponential Backoff

When a handler fails with `RETRYABLE` or a lease expires:

- If `attemptCount < maxAttempts`:
  - Backoff delay computes as `min(maxDelayMs, baseDelayMs * 2^(attemptCount - 1)) + jitter`.
  - `TaskRun` transitions to `RETRYING` with `nextRunAt = NOW() + delay`.
  - BullMQ delayed dispatch or the scheduler dispatcher releases it once `nextRunAt` arrives.
- If `attemptCount >= maxAttempts` or failure class is `NON_RETRYABLE`:
  - `TaskRun` transitions to `DEAD_LETTER`.
  - A durable `DeadLetterRecord` is inserted atomically alongside failure audit details.
  - Downstream `ON_SUCCESS` tasks mark `SKIPPED` unless the failed task is later replayed.

## 5. Idempotent Execution Design

- Every `TaskRun` carries an `idempotencyKey` (`workflowExecutionId:taskKey` by default or caller-supplied).
- Handlers persist outputs keyed deterministically in `TaskRun.outputPayloadJson` and avoid repeating external side effects if a previous succeeded output already satisfies the key.

## 6. Redis Unavailability and Reconciliation

- BullMQ clients configure resilient exponential reconnect backoff.
- All state transitions commit to PostgreSQL first.
- Every `SCHEDULER_RECONCILE_INTERVAL_MS` and on every Redis `ready` reconnect event, the Scheduler scans PostgreSQL for tasks in `READY` or `RETRYING` (`nextRunAt <= NOW()`) that lack an active Redis dispatch job and enqueues them idempotently (`jobId = "task-" + taskRunId + "-attempt-" + attemptCount`).
- While Redis is disconnected, workers continue picking up work directly via the PostgreSQL `SKIP LOCKED` fallback poll loop.
