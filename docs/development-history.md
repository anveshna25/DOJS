# DOJS Planning and Development History

This document summarizes the pre-implementation research, design iteration, and milestone breakdown conducted prior to repository initialization and active MVP construction on 29-30 November 2026. All Git commit timestamps, pull requests, issues, and milestones in the repository reflect actual execution history.

## Retrospective Design Phase (24-28 November 2026)

### 24 November 2026 - Scope Analysis and Stack Selection

- Defined the core problem statement: eliminating split-brain task execution, lost in-flight work on process crashes, and lack of DAG dependency orchestration in traditional queue-only job runners.
- Evaluated Express + TypeScript vs. Rust (Axum/Tokio) for the initial release. Adopted an Express 5 + TypeScript API for rapid control plane delivery while isolating PostgreSQL state machines, schemas, and worker protocols so Scheduler and Worker components can later migrate to Rust cleanly.
- Established PostgreSQL + Prisma as the authoritative persistent store and Redis + BullMQ strictly for fast dispatch signaling, delayed wakeups, and pub/sub event fanout.

### 25-26 November 2026 - Schema Modeling and Concurrency Protocol

- Designed the relational entity model covering identity/RBAC, versioned workflows, normalized DAG edges (`task_dependencies`), runtime executions (`workflow_executions`, `task_runs`), worker fleet registration (`workers`, `worker_heartbeats`), leased attempts (`task_leases`, `task_attempts`), dead-letter records, and structured execution logs.
- Specified the transactional `FOR UPDATE SKIP LOCKED` claim query and monotonic `fencingToken` counter to guard against stale worker commits after lease expiration or transient network stalls.
- Defined the "Monthly Report Generation" sample DAG (`fetch_data -> [process_sales, process_customer] -> merge_data -> generate_pdf -> send_report`) to validate fan-out parallelism, fan-in joins, and intermediate payload passing.

### 27-28 November 2026 - Control Plane UX and GitHub Delivery Plan

- Evaluated initial dark telemetry control plane wireframes and raised UI requirements to full production engineering standards: interactive React Flow DAG creation, synchronized execution Gantt waterfalls, real-time Socket.IO log following, accessible keyboard/table semantics, and WCAG AA dark-surface contrast calibration.
- Structured the implementation plan into 30 scoped milestones (`M01` through `M30`) spanning infrastructure, database migrations, backend APIs, scheduler orchestration, worker runtime, 16+ frontend routes, Docker Compose packaging, and distributed fault-injection testing.

## Active MVP Implementation Sprint (29-30 November 2026)

- **29 November 2026**: Repository created (`anveshna25/DOJS`), 30 milestones and linked issues published, monorepo foundation bootstrapped, PostgreSQL schema migrated, Express API, standalone Scheduler, Worker runtime, and React Control Plane implemented and integrated.
- **29-30 November 2026**: Multi-worker distributed fault-tolerance testing (worker crash recovery, lease expiration, fencing token rejection, retry backoff, DLQ replay, Redis reconciliation), UI verification, documentation finalization, and MVP release.
