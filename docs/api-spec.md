# DOJS REST and Socket.IO API Specification

All REST endpoints are mounted under `/api/v1` and documented interactively via OpenAPI 3.1 at `/api/v1/docs` (and `/api/v1/openapi.json`).

## Authentication and Headers

- **User Auth**: Bearer JWT (`Authorization: Bearer <accessToken>`). Refresh tokens rotate on `POST /api/v1/auth/refresh`.
- **Worker Auth**: Worker token issued during `POST /api/v1/workers/register` (`Authorization: Worker <workerToken>` or `x-worker-token`).
- **Response Envelope**:
  ```json
  {
    "ok": true,
    "data": {},
    "meta": { "page": 1, "limit": 20, "total": 100 }
  }
  ```
- **Error Envelope**:
  ```json
  {
    "ok": false,
    "error": {
      "code": "STALE_LEASE_REJECTED",
      "message": "Lease fencing token 7 superseded by 8",
      "details": {}
    }
  }
  ```

## Endpoints by Domain

### Auth and Users

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/login` | Public | Authenticate user and issue JWT pair |
| POST | `/auth/refresh` | Public | Rotate refresh token |
| POST | `/auth/logout` | Authenticated | Revoke current refresh token |
| GET | `/auth/me` | Authenticated | Return current profile and role permissions |
| GET | `/users` | Admin | List users and roles |
| POST | `/users` | Admin | Create user account |
| PATCH | `/users/:id` | Admin | Update user role or active state |
| GET | `/roles` | Admin | List roles and permission bindings |
| GET | `/audit-logs` | Admin/Operator | Query paginated audit trail |

### Jobs and Tasks

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/jobs` | Viewer+ | List jobs with status/queue/search filters |
| POST | `/jobs` | Operator+ | Create standalone or template job |
| GET | `/jobs/:id` | Viewer+ | Inspect job definition and recent executions |
| PATCH | `/jobs/:id` | Operator+ | Update job config, payload, retry policy |
| DELETE | `/jobs/:id` | Operator+ | Archive/delete job |
| POST | `/jobs/:id/run` | Operator+ | Immediately trigger execution for job |
| GET | `/tasks` | Viewer+ | List task definitions and recent task runs |
| GET | `/tasks/handlers` | Viewer+ | List registered task handler specs |
| GET | `/tasks/:id` | Viewer+ | Inspect task run details, attempts, leases, logs |
| POST | `/tasks` | Operator+ | Create reusable task definition |

### Workflows and DAGs

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/workflows` | Viewer+ | List workflows with latest version metadata |
| POST | `/workflows` | Operator+ | Create workflow with validated DAG version |
| GET | `/workflows/:id` | Viewer+ | Fetch workflow, versions, nodes, dependency edges |
| PATCH | `/workflows/:id` | Operator+ | Publish new validated DAG version or metadata update |
| DELETE | `/workflows/:id` | Operator+ | Soft-archive or delete workflow |
| POST | `/workflows/:id/trigger` | Operator+ | Start a new workflow execution immediately or delayed |
| POST | `/workflows/validate-dag` | Viewer+ | Run cycle detection and topological level check |

### Schedules

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/schedules` | Viewer+ | List schedules with next run calculations |
| POST | `/schedules` | Operator+ | Create immediate, delayed, or cron schedule |
| PATCH | `/schedules/:id` | Operator+ | Update cron, timezone, payload, or pause/resume |
| DELETE | `/schedules/:id` | Operator+ | Delete schedule |
| POST | `/schedules/:id/trigger-now` | Operator+ | Manually invoke a scheduled target immediately |

### Executions, Logs and Dead-Letter Queue

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/executions` | Viewer+ | Paginated runs list with status, workflow, search filters |
| GET | `/executions/:id` | Viewer+ | Full execution graph state, Gantt timings, attempts, logs |
| POST | `/executions/:id/cancel` | Operator+ | Cancel pending/running execution |
| POST | `/executions/:id/rerun-failed` | Operator+ | Reset failed/DLQ tasks in run for re-execution |
| GET | `/logs` | Viewer+ | Search structured execution logs across runs and workers |
| GET | `/dlq` | Viewer+ | List dead-letter queue entries |
| POST | `/dlq/:id/replay` | Operator+ | Replay dead-letter task into queue |
| POST | `/dlq/replay-batch` | Operator+ | Bulk replay selected DLQ records |
| POST | `/dlq/:id/discard` | Operator+ | Mark DLQ entry discarded with audit note |

### Workers and Fleet

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/workers` | Viewer+ | List registered workers, capabilities, active leases, heartbeat history |
| GET | `/workers/:id` | Viewer+ | Inspect worker telemetry, leases, and attempt history |
| POST | `/workers/:id/drain` | Operator+ | Put worker in `DRAINING` state so it stops claiming new work |
| POST | `/workers/:id/resume` | Operator+ | Resume `DRAINING` worker back to `ONLINE` |
| POST | `/workers/register` | Worker Secret | Register worker identity and issue worker token |
| POST | `/workers/:id/heartbeat` | Worker Auth | Record heartbeat cadence and host load metrics |
| POST | `/workers/:id/deregister` | Worker Auth | Gracefully mark worker `OFFLINE` during shutdown |

### Analytics, Settings and Health

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/analytics/overview` | Viewer+ | Live summary KPIs, queue depth, worker utilization |
| GET | `/analytics/timeseries` | Viewer+ | Hourly execution, failure, retry, and duration distributions |
| GET | `/settings` | Viewer+ | Read scheduler & worker operational settings |
| PATCH | `/settings` | Admin | Update operational settings |
| GET | `/health` | Public | Liveness and PostgreSQL/Redis readiness status |

## Socket.IO Real-Time Events

Clients connect to Socket.IO `/` (authenticated optionally with JWT for filtered rooms or live dashboard monitoring) and receive typed events:

- `execution:updated` (`executionId`, `status`, `durationMs`)
- `task:updated` (`executionId`, `taskRunId`, `taskKey`, `status`, `attemptCount`, `fencingToken`)
- `worker:heartbeat` (`workerId`, `workerCode`, `status`, `activeTaskCount`, `cpuLoadPercent`, `memoryUsageMb`, `recordedAt`)
- `worker:status` (`workerId`, `workerCode`, `status`, `reason`)
- `lease:event` (`type`: `ACQUIRED | RENEWED | EXPIRED | RELEASED | STALE_REJECTED`, `taskRunId`, `workerId`, `fencingToken`)
- `log:appended` (`executionId`, `taskRunId`, `workerId`, `level`, `message`, `timestamp`)
- `dlq:updated` (`dlqId`, `taskRunId`, `status`)
