# DOJS Deployment and Operations Guide

## Running Locally with Node.js

### 1. Start PostgreSQL and Redis

Ensure PostgreSQL 16+ is listening on `localhost:5432` and Redis 7+ is listening on `localhost:6379` (configure connection strings in `.env`).

### 2. Configure Environment

```bash
cp .env.example .env
```

Update `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `WORKER_REGISTRATION_SECRET` for non-local environments.

### 3. Migrate and Seed Database

```bash
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
```

Seeding creates three default demo accounts (change credentials outside local evaluation) and provisions the **Monthly Report Generation** sample workflow plus sample recurring/delayed schedules.

### 4. Launch Processes Independently

Run each subsystem in its own shell so process lifecycles can be observed and fault-tested independently:

```bash
npm run dev:backend
npm run dev:scheduler
WORKER_NAME=worker-alpha npm run dev:worker
WORKER_NAME=worker-beta npm run dev:worker
npm run dev:frontend
```

- Backend API & OpenAPI docs: `http://localhost:4000/api/v1/docs`
- Control Plane UI: `http://localhost:5174`

## Running with Docker Compose

Build and start the entire distributed stack (PostgreSQL, Redis, API, Scheduler, two independent worker containers, and Frontend):

```bash
docker compose up --build -d
```

Check container health:

```bash
docker compose ps
docker compose logs -f scheduler worker-alpha worker-beta
```

To test fault recovery under Docker Compose, stop one worker mid-execution (`docker compose stop worker-alpha`) while a multi-stage workflow is running and observe the Scheduler mark it offline, expire its lease, and allow `worker-beta` to recover and finish the interrupted task.
