# DOJS - Distributed Orchestration and Job Scheduling System

DOJS is a full-stack distributed job scheduling and workflow orchestration platform. It separates durable orchestration state in PostgreSQL, fast dispatch and pub/sub notifications in Redis and BullMQ, an independent DAG scheduler process, multiple independent worker runtimes, and a real-time React control plane powered by Socket.IO.

## System Components

| Component | Package | Responsibility |
| --- | --- | --- |
| Control Plane UI | `frontend/` | React 19, Vite, Tailwind CSS, React Flow DAG editor, Recharts telemetry, Socket.IO client |
| REST API & Realtime Gateway | `backend/` | Express 5 `/api/v1` endpoints, Zod validation, RBAC, Prisma ORM, OpenAPI docs, Socket.IO bridge |
| Orchestrator & Watchdog | `scheduler/` | DAG cycle checks, topological readiness, cron/delayed dispatch, lease expiration recovery, PG-to-Redis reconciliation |
| Distributed Worker Runtime | `worker/` | Registration, periodic heartbeats, transactional `SKIP LOCKED` task claiming with fencing tokens, task handlers, graceful shutdown |
| Domain Contracts | `packages/shared/` | Shared TypeScript types, state machine enums, RBAC permissions, Zod DTOs, event envelopes |

## Architecture Principles

1. **PostgreSQL is authoritative.** Jobs, tasks, DAG versions, dependencies, execution runs, attempts, leases, fencing tokens, heartbeats, logs, dead letters, and audit trails are persisted transactionally in PostgreSQL.
2. **Redis is reconstructible coordination.** BullMQ handles fast wake-up dispatch and backoff timers while Redis Pub/Sub distributes Socket.IO events. When Redis restarts or disconnects, pending `READY` and `RETRYING` work is reconstructed from PostgreSQL.
3. **Fenced lease execution prevents split-brain writes.** Workers claim tasks atomically using database row locks and monotonic `fencingToken` increments. Expired leases are reclaimed by the scheduler; stale completion reports carrying outdated tokens are rejected.
4. **Migration-ready boundaries.** Scheduler and worker runtimes interact strictly over PostgreSQL schemas and Redis/API contracts defined in `packages/shared`, keeping a clean path to replace Node.js execution services with Rust (Axum + Tokio + SQLx) without changing the database or frontend.

## Quick Start (Local Development)

### Prerequisites

- Node.js 22+ (tested on Node 24)
- PostgreSQL 16+
- Redis 7+ (Redis 5+ required for BullMQ)

### Setup

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Install workspace dependencies:
   ```bash
   npm install
   ```
3. Run database migrations and seed initial users plus the Monthly Report Generation workflow:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. Start each subsystem in separate terminals (or run via root scripts / Docker Compose):
   ```bash
   # Terminal 1: Backend API + Socket.IO (port 4000)
   npm run dev:backend

   # Terminal 2: Standalone Scheduler Process
   npm run dev:scheduler

   # Terminal 3: Independent Worker Node 1
   WORKER_NAME=worker-alpha npm run dev:worker

   # Terminal 4: Independent Worker Node 2
   WORKER_NAME=worker-beta npm run dev:worker

   # Terminal 5: Frontend Control Plane (port 5174)
   npm run dev:frontend
   ```

### Docker Compose

Run the complete multi-service topology (PostgreSQL, Redis, backend API, scheduler, 2 independent workers, and frontend) using:

```bash
docker compose up --build
```

## Documentation

- [System Architecture](docs/architecture.md)
- [Database Schema](docs/database-schema.md)
- [REST & Socket.IO API Specification](docs/api-spec.md)
- [Distributed Execution & Recovery Protocol](docs/distributed-execution.md)
- [Deployment & Operations Guide](docs/deployment-guide.md)
- [Milestones & Roadmap](docs/milestones-and-roadmap.md)
- [Planning & Development History](docs/development-history.md)
