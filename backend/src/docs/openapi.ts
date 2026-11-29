export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "DOJS Control Plane API",
    version: "0.1.0",
    description:
      "REST API for DOJS Distributed Orchestration and Job Scheduling System. PostgreSQL holds authoritative orchestration state.",
  },
  servers: [{ url: "/api/v1" }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/health": { get: { summary: "Service and dependency health status", responses: { "200": { description: "OK" } } } },
    "/auth/login": { post: { summary: "Authenticate operator account", responses: { "200": { description: "JWT tokens issued" } } } },
    "/auth/refresh": { post: { summary: "Rotate refresh token", responses: { "200": { description: "New JWT pair" } } } },
    "/auth/me": { get: { summary: "Current authenticated profile and permissions", responses: { "200": { description: "Operator profile" } } } },
    "/jobs": {
      get: { summary: "List jobs", responses: { "200": { description: "Job list" } } },
      post: { summary: "Create job definition", responses: { "201": { description: "Job created" } } },
    },
    "/jobs/{id}/run": { post: { summary: "Trigger immediate job execution", responses: { "201": { description: "Execution started" } } } },
    "/tasks": { get: { summary: "List task runs and task definitions", responses: { "200": { description: "Tasks" } } } },
    "/tasks/handlers": { get: { summary: "Registered worker task handlers", responses: { "200": { description: "Handler catalog" } } } },
    "/workflows": {
      get: { summary: "List DAG workflows", responses: { "200": { description: "Workflows" } } },
      post: { summary: "Create DAG workflow with cycle verification", responses: { "201": { description: "Workflow created" } } },
    },
    "/workflows/validate-dag": { post: { summary: "Validate graph topology and cycles", responses: { "200": { description: "DAG analysis" } } } },
    "/workflows/{id}/trigger": { post: { summary: "Start workflow execution", responses: { "201": { description: "Execution triggered" } } } },
    "/schedules": {
      get: { summary: "List immediate, delayed, and cron schedules", responses: { "200": { description: "Schedules" } } },
      post: { summary: "Create schedule", responses: { "201": { description: "Schedule created" } } },
    },
    "/executions": { get: { summary: "List workflow executions", responses: { "200": { description: "Executions" } } } },
    "/executions/{id}": { get: { summary: "Inspect execution DAG, Gantt timings, leases, and logs", responses: { "200": { description: "Execution details" } } } },
    "/executions/{id}/cancel": { post: { summary: "Cancel active execution", responses: { "200": { description: "Cancelled" } } } },
    "/executions/{id}/rerun-failed": { post: { summary: "Re-queue failed/DLQ tasks in execution", responses: { "200": { description: "Re-queued" } } } },
    "/workers": { get: { summary: "List registered workers, active leases, and heartbeats", responses: { "200": { description: "Worker fleet" } } } },
    "/workers/{id}/drain": { post: { summary: "Drain worker gracefully", responses: { "200": { description: "Draining" } } } },
    "/dlq": { get: { summary: "List dead-letter queue records", responses: { "200": { description: "DLQ list" } } } },
    "/dlq/{id}/replay": { post: { summary: "Replay dead-lettered task", responses: { "200": { description: "Replayed" } } } },
    "/logs": { get: { summary: "Query execution logs", responses: { "200": { description: "Logs" } } } },
    "/analytics/overview": { get: { summary: "Operational metrics summary", responses: { "200": { description: "Overview KPIs" } } } },
    "/analytics/timeseries": { get: { summary: "24h hourly series and handler latency percentiles", responses: { "200": { description: "Timeseries" } } } },
    "/settings": {
      get: { summary: "Read runtime configuration", responses: { "200": { description: "Settings" } } },
      patch: { summary: "Update runtime configuration", responses: { "200": { description: "Updated" } } },
    },
  },
};
