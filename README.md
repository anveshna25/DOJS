# DOJS - Distributed Orchestration and Job Scheduling System

DOJS is a full-stack distributed job scheduling and workflow orchestration platform. It separates durable orchestration state in PostgreSQL, fast dispatch and pub/sub notifications in Redis and BullMQ, an independent DAG scheduler process, multiple independent worker runtimes, and a real-time React control plane powered by Socket.IO.

---

## A. Problem Statement

Modern backend applications frequently need to run background jobs and multi-step workflows—such as generating reports, processing batches, syncing data, and sending notifications. Traditional cron jobs and single-process queues break down at scale because:
- **No dependency management:** Flat cron jobs cannot model multi-step pipelines where downstream tasks must wait for upstream tasks to succeed.
- **Single points of failure & split-brain writes:** If a worker crashes mid-task or stalls, naive queues either lose the job or allow two workers to execute the same task simultaneously.
- **Poor observability:** Developers lack a live view of task progress, retry attempts, dead-letter queues (DLQ), and worker health.

**Target Users & Real-World Use Case:**
DOJS is built for backend engineers, DevOps/platform teams, and organizations running scheduled or event-driven pipelines (e.g., automated Monthly Report Generation, ETL batches, invoice processing, and webhook orchestration) that require durability, fault tolerance, and real-time visibility.

---

## B. Solution & Technology Stack

DOJS solves these problems by combining a visual DAG workflow builder, a transactional PostgreSQL state machine, a Redis/BullMQ dispatch layer, and horizontally scalable worker nodes with fenced leases.

### Key Features Implemented
- **Visual DAG Workflow Editor:** Create, version, and validate Directed Acyclic Graphs (cycle detection + topological readiness).
- **Flexible Scheduling:** Immediate triggers, delayed runs, and cron-based schedules with timezone support.
- **Fault-Tolerant Distributed Execution:** Atomic task claiming via PostgreSQL `SKIP LOCKED` and monotonic `fencingToken` leases; stalled worker leases are automatically reclaimed by the scheduler watchdog.
- **Dead-Letter Queue (DLQ) & Retries:** Configurable retry policies with backoff, plus single/batch DLQ replay and discard.
- **Real-Time Control Plane:** Live execution graphs, Gantt timings, structured logs, analytics KPIs, and worker telemetry via Socket.IO.
- **Role-Based Access Control (RBAC):** JWT authentication with `Admin`, `Operator`, and `Viewer` roles, plus authenticated `Worker` nodes.

### Technology Stack

| Layer | Technologies | How It Solves the Problem |
| --- | --- | --- |
| **Control Plane UI** | React 19, Vite, Tailwind CSS, React Flow, Recharts, Socket.IO Client | Provides a real-time dashboard, interactive DAG editor, execution telemetry, and worker fleet management. |
| **REST API & Realtime Gateway** | Node.js, Express 5, TypeScript, Prisma ORM, Zod, OpenAPI 3.1, Socket.IO | Exposes validated `/api/v1` CRUD endpoints, RBAC enforcement, and live WebSocket event broadcasting. |
| **Primary Database** | PostgreSQL 16+ | Single source of truth for jobs, DAG versions, runs, attempts, leases, fencing tokens, logs, DLQ, and audit trails. |
| **Queue & Pub/Sub** | Redis 7+, BullMQ | Handles fast wake-up dispatch, delayed/backoff timers, and cross-process Socket.IO event pub/sub. |
| **Orchestrator & Watchdog** | Standalone Node.js `scheduler/` service | Evaluates DAG readiness, triggers cron schedules, reclaims expired worker leases, and reconciles PG-to-Redis state. |
| **Worker Runtime** | Standalone Node.js `worker/` service | Registers with the control plane, sends periodic heartbeats, claims tasks atomically, and executes handlers. |
| **Shared Contracts** | `packages/shared/` | Shared TypeScript types, state machine enums, RBAC permissions, and Zod DTOs across all services. |

---

## C. How to Run the Application

### Prerequisites
- **Node.js** 22+ (tested on Node 24)
- **PostgreSQL** 16+
- **Redis** 7+ (Redis 5+ required for BullMQ)
- **Docker & Docker Compose** (optional, for containerized setup)

### 1. Clone the Repository
```bash
git clone <your-repo-url>
cd DOJS
```

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Update `.env` if needed (default local connections expect PostgreSQL on `127.0.0.1:5432` and Redis on `127.0.0.1:6379`).

### 3. Install Dependencies
```bash
npm install
```

### 4. Database Setup & Seeding
```bash
npm run db:migrate
npm run db:seed
```

### 5. Run the Application (Local Development)
Start each subsystem in separate terminals:
```bash
# Terminal 1: Backend API + Socket.IO (port 4000)
npm run dev:backend

# Terminal 2: Standalone Scheduler Process
npm run dev:scheduler

# Terminal 3: Independent Worker Node 1
WORKER_NAME=worker-node-1 npm run dev:worker

# Terminal 4: Independent Worker Node 2 (optional)
WORKER_NAME=worker-beta npm run dev:worker

# Terminal 5: Frontend Control Plane (port 5174)
npm run dev:frontend
```

### Or Run Everything with Docker Compose
```bash
docker compose up --build
```

### Application Access URLs
- **Frontend Control Plane:** `http://localhost:5174`
- **Backend REST API:** `http://localhost:4000/api/v1`
- **OpenAPI / Swagger Docs:** `http://localhost:4000/api/v1/docs`
- **Health Check:** `http://localhost:4000/api/v1/health`

---

## D. Actors / User Roles

| Actor | Authentication | Responsibilities & Permissions |
| --- | --- | --- |
| **Admin** | Bearer JWT | Full system access: manage users, assign roles, view audit logs, update global scheduler/worker operational settings, plus all Operator & Viewer capabilities. |
| **Operator** | Bearer JWT | Create, update, delete, and trigger workflows, jobs, and schedules; cancel or rerun failed executions; replay/discard DLQ entries; drain or resume worker nodes. |
| **Viewer** | Bearer JWT | Read-only access to dashboards, workflows, jobs, executions, logs, DLQ entries, worker telemetry, and analytics. |
| **Worker Node** | Worker Secret / Worker Token | Automated execution runtime: registers with the control plane, sends periodic heartbeats, claims and executes tasks, and deregisters on shutdown. |

---

## E. Actor-Wise API Documentation

All REST endpoints are mounted under `/api/v1`. Interactive OpenAPI 3.1 docs are available at `/api/v1/docs`.

### 1. Public / Authentication

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/login` | Public | Authenticate user and issue JWT access + refresh tokens |
| `POST` | `/api/v1/auth/refresh` | Public | Rotate refresh token |
| `POST` | `/api/v1/auth/logout` | Authenticated | Revoke current refresh token |
| `GET` | `/api/v1/auth/me` | Authenticated | Get current user profile and role permissions |
| `GET` | `/api/v1/health` | Public | Check API, PostgreSQL, and Redis readiness |

**Example Request (`POST /api/v1/auth/login`):**
```json
{
  "email": "admin@dojs.dev",
  "password": "Password123!"
}
```

**Example Response:**
```json
{
  "ok": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "usr_01",
      "email": "admin@dojs.dev",
      "role": "ADMIN"
    }
  }
}
```

---

### 2. Actor: Admin

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/users` | Bearer JWT (Admin) | List all users and their roles |
| `POST` | `/api/v1/users` | Bearer JWT (Admin) | Create a new user account |
| `PATCH` | `/api/v1/users/:id` | Bearer JWT (Admin) | Update user role or active status |
| `GET` | `/api/v1/roles` | Bearer JWT (Admin) | List roles and permission bindings |
| `GET` | `/api/v1/audit-logs` | Bearer JWT (Admin/Operator) | Query paginated audit trail |
| `PATCH` | `/api/v1/settings` | Bearer JWT (Admin) | Update scheduler & worker operational settings |

**Example Request (`POST /api/v1/users`):**
```json
{
  "email": "operator@dojs.dev",
  "name": "Ops Engineer",
  "password": "SecurePassword123!",
  "role": "OPERATOR"
}
```

**Example Response:**
```json
{
  "ok": true,
  "data": {
    "id": "usr_02",
    "email": "operator@dojs.dev",
    "name": "Ops Engineer",
    "role": "OPERATOR",
    "isActive": true
  }
}
```

---

### 3. Actor: Operator (Includes Viewer Read Access)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/workflows` | Bearer JWT (Operator+) | Create a workflow with a validated DAG |
| `PATCH` | `/api/v1/workflows/:id` | Bearer JWT (Operator+) | Publish a new DAG version or update metadata |
| `DELETE` | `/api/v1/workflows/:id` | Bearer JWT (Operator+) | Archive or delete a workflow |
| `POST` | `/api/v1/workflows/:id/trigger` | Bearer JWT (Operator+) | Trigger a workflow execution immediately or delayed |
| `POST` | `/api/v1/jobs` | Bearer JWT (Operator+) | Create a standalone job |
| `PATCH` | `/api/v1/jobs/:id` | Bearer JWT (Operator+) | Update job config, payload, or retry policy |
| `DELETE` | `/api/v1/jobs/:id` | Bearer JWT (Operator+) | Archive/delete a job |
| `POST` | `/api/v1/jobs/:id/run` | Bearer JWT (Operator+) | Immediately trigger a job |
| `POST` | `/api/v1/schedules` | Bearer JWT (Operator+) | Create immediate, delayed, or cron schedule |
| `PATCH` | `/api/v1/schedules/:id` | Bearer JWT (Operator+) | Update cron, timezone, or pause/resume |
| `DELETE` | `/api/v1/schedules/:id` | Bearer JWT (Operator+) | Delete a schedule |
| `POST` | `/api/v1/executions/:id/cancel` | Bearer JWT (Operator+) | Cancel a pending or running execution |
| `POST` | `/api/v1/executions/:id/rerun-failed` | Bearer JWT (Operator+) | Reset failed/DLQ tasks for re-execution |
| `POST` | `/api/v1/dlq/:id/replay` | Bearer JWT (Operator+) | Replay a dead-letter task into the queue |
| `POST` | `/api/v1/workers/:id/drain` | Bearer JWT (Operator+) | Put worker in `DRAINING` state |
| `POST` | `/api/v1/workers/:id/resume` | Bearer JWT (Operator+) | Resume `DRAINING` worker back to `ONLINE` |

**Example Request (`POST /api/v1/workflows/:id/trigger`):**
```json
{
  "input": {
    "reportMonth": "2026-12"
  }
}
```

**Example Response:**
```json
{
  "ok": true,
  "data": {
    "executionId": "exec_9f82a1",
    "workflowId": "wf_monthly_report",
    "status": "PENDING",
    "triggeredAt": "2026-12-05T14:30:00.000Z"
  }
}
```

---

### 4. Actor: Viewer

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/workflows` | Bearer JWT (Viewer+) | List workflows with latest version metadata |
| `GET` | `/api/v1/workflows/:id` | Bearer JWT (Viewer+) | Fetch workflow, versions, nodes, and edges |
| `POST` | `/api/v1/workflows/validate-dag` | Bearer JWT (Viewer+) | Validate DAG for cycles and topological levels |
| `GET` | `/api/v1/jobs` | Bearer JWT (Viewer+) | List jobs with status/queue/search filters |
| `GET` | `/api/v1/executions` | Bearer JWT (Viewer+) | Paginated list of workflow/job runs |
| `GET` | `/api/v1/executions/:id` | Bearer JWT (Viewer+) | Full execution graph state, Gantt timings, and logs |
| `GET` | `/api/v1/logs` | Bearer JWT (Viewer+) | Search structured execution logs |
| `GET` | `/api/v1/dlq` | Bearer JWT (Viewer+) | List dead-letter queue entries |
| `GET` | `/api/v1/workers` | Bearer JWT (Viewer+) | List registered workers, capabilities, and heartbeats |
| `GET` | `/api/v1/analytics/overview` | Bearer JWT (Viewer+) | Live summary KPIs, queue depth, and utilization |

**Example Request (`GET /api/v1/workers`):**
No request body required (`Authorization: Bearer <accessToken>`).

**Example Response:**
```json
{
  "ok": true,
  "data": [
    {
      "id": "fdcd5cac-ca12-4530-9e95-baedea01ec5d",
      "workerCode": "worker-node-1",
      "status": "ONLINE",
      "concurrency": 4,
      "queues": ["default", "reports", "notifications", "pdf-render"]
    }
  ]
}
```

---

### 5. Actor: Worker Node

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/workers/register` | Worker Secret | Register worker identity and issue worker token |
| `POST` | `/api/v1/workers/:id/heartbeat` | Worker Token | Record heartbeat cadence and host load metrics |
| `POST` | `/api/v1/workers/:id/deregister` | Worker Token | Gracefully mark worker `OFFLINE` on shutdown |

**Example Request (`POST /api/v1/workers/register`):**
```json
{
  "workerCode": "worker-node-1",
  "queues": ["default", "reports"],
  "capabilities": ["fetch_data", "generate_pdf"],
  "concurrency": 4
}
```

**Example Response:**
```json
{
  "ok": true,
  "data": {
    "workerId": "fdcd5cac-ca12-4530-9e95-baedea01ec5d",
    "workerToken": "wrk_tok_..."
  }
}
```

---

## Documentation

- [System Architecture](docs/architecture.md)
- [Database Schema](docs/database-schema.md)
- [REST & Socket.IO API Specification](docs/api-spec.md)
- [Distributed Execution & Recovery Protocol](docs/distributed-execution.md)
- [Deployment & Operations Guide](docs/deployment-guide.md)
- [Milestones & Roadmap](docs/milestones-and-roadmap.md)
- [Planning & Development History](docs/development-history.md)
