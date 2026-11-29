# DOJS Engineering Milestones and Roadmap (M01-M30)

Delivery targets a working full-stack MVP on 29-30 November 2026 across 30 progressive milestones.

| ID | Milestone | Primary Area | Key Deliverables |
| --- | --- | --- | --- |
| M01 | Architecture, System Contracts and Monorepo Foundation | Architecture | Workspace layout, environment templates, architecture and protocol specifications |
| M02 | PostgreSQL Relational Schema and Core Prisma Migrations | Database | Normalized 21-table schema, foreign keys, indexes, SQL migrations |
| M03 | Workspace Tooling, TypeScript and Shared Domain Contracts | Shared | Shared enums, Zod validation schemas, Socket.IO event contracts, RBAC matrix |
| M04 | Authentication, JWT Session and RBAC Security Layer | Backend | Password hashing, JWT access/refresh rotation, role authorization middleware |
| M05 | Express API Core, Validation and Error Framework | Backend | Express 5 setup, rate limiting, helmet, structured JSON logging, OpenAPI docs |
| M06 | Job and Task CRUD Endpoints and Handler Catalog | Backend | Job/task REST APIs, registered handler catalog, manual run triggers |
| M07 | Workflow Definition, Versioning and Validation API | Backend | Immutable DAG versions, node/edge persistence, topological validation endpoint |
| M08 | Schedule Configuration API | Backend | Immediate, delayed, and cron+timezone schedule endpoints with next-run preview |
| M09 | Execution Inspection, Filtering and Log Query API | Backend | Run list filters, detailed execution waterfall endpoint, log search pagination |
| M10 | Dead-Letter Queue Inspection, Replay and Discard API | Backend | DLQ query routes, single/batch replay workflow, discard auditing |
| M11 | Redis Infrastructure, BullMQ Queues and Pub/Sub Bridge | Redis | Resilient Redis client wrapper, BullMQ multi-queue setup, pub/sub event bus |
| M12 | DAG Dependency Resolver and Cycle Detection Engine | Scheduler | Cycle validation, Kahn topological ordering, conditional edge evaluation |
| M13 | Standalone Scheduler Process and Readiness Evaluator | Scheduler | Independent scheduler daemon, pending-to-ready promotion, execution state rollups |
| M14 | Cron, Timezone and Delayed Schedule Firing Engine | Scheduler | Due schedule locking, cron-parser timezone calculation, recurring run creation |
| M15 | Worker Registration, Token Auth and Heartbeat Protocol | Worker | Independent worker entrypoint, registration auth, periodic telemetry heartbeats |
| M16 | Atomic Task Claiming, Leases and Fencing Tokens | Worker | Transactional `SKIP LOCKED` claims, lease issuance, monotonic fencing checks |
| M17 | Worker Execution Loop, Retry Backoff and Idempotency | Worker | Concurrent slot execution, exponential retry scheduling, idempotent handlers |
| M18 | Heartbeat Watchdog, Lease Expiration and Crash Recovery | Scheduler | Missed-beat offline detection, expired lease reclamation, task re-dispatch |
| M19 | Redis Disconnection Handling and PG Reconciliation | Scheduler | Outage tolerance, startup and reconnect reconciliation from PostgreSQL |
| M20 | Socket.IO Real-Time Event Streaming and Log Broadcast | Realtime | Redis-to-Socket.IO event forwarding for runs, tasks, workers, leases, logs |
| M21 | Sample Workflow Seeding and Monthly Report Pipeline | End-to-End | 6-node Monthly Report DAG, realistic data/PDF/delivery handlers, deterministic seeds |
| M22 | Control Plane Shell, Design Tokens and Dark Theme System | Frontend | OKLCH dark graphite design system, accessible layout shell, Cmd+K navigation |
| M23 | Operational Dashboard, Throughput Charts and Fleet Pulse | Frontend | Live KPIs, 24h execution trend chart, queue depth bars, recent runs feed |
| M24 | Jobs, Tasks and Schedules Control Plane Views | Frontend | Full CRUD tables, detail inspectors, schedule cron builder and toggle actions |
| M25 | Interactive React Flow DAG Workflow Builder | Frontend | Visual canvas node/edge editor, live cycle warnings, node inspector, version save |
| M26 | Execution Detail, Gantt Timeline and Live Log Stream | Frontend | Interactive run DAG, synchronized waterfall timeline, streaming follow logs |
| M27 | Worker Fleet Monitor, Lease Inspector and DLQ Replay UI | Frontend | Live heartbeat cadence bars, active leases view, worker drain/resume, DLQ replay |
| M28 | System Analytics, Audit Logs, Users and Settings UI | Frontend | Recharts latency/failure analytics, audit log stream, RBAC admin, settings form |
| M29 | Docker Containerization and Compose Orchestration | Infra | Multi-stage Dockerfiles for all services, compose healthchecks, named volumes |
| M30 | Distributed Fault-Tolerance Verification and Release | QA & Docs | Multi-worker kill test, lease recovery validation, testing report, v0.1.0 release |
