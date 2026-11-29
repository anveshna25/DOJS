import crypto from "crypto";
import path from "path";
import bcrypt from "bcryptjs";
import { PrismaClient, type Prisma } from "@prisma/client";
import { PERMISSIONS, ROLE_PERMISSION_MAP } from "@dojs/shared";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), "../.env") });
dotenv.config();

const prisma = new PrismaClient();

async function seedRbac() {
  for (const code of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code },
      update: {},
      create: { code, description: `Permission ${code}` },
    });
  }

  const descriptions: Record<string, string> = {
    ADMIN: "Full control plane administrator access",
    OPERATOR: "Orchestration operator for jobs, workflows, schedules, workers, and DLQ",
    VIEWER: "Read-only observer across runs, topology, telemetry, and logs",
  };

  for (const [roleName, permCodes] of Object.entries(ROLE_PERMISSION_MAP)) {
    const role = await prisma.role.upsert({
      where: { name: roleName as "ADMIN" | "OPERATOR" | "VIEWER" },
      update: { description: descriptions[roleName] },
      create: {
        name: roleName as "ADMIN" | "OPERATOR" | "VIEWER",
        description: descriptions[roleName],
      },
    });

    const perms = await prisma.permission.findMany({
      where: { code: { in: [...permCodes] } },
    });

    for (const perm of perms) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }
}

async function seedUsers() {
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: "ADMIN" } });
  const operatorRole = await prisma.role.findUniqueOrThrow({ where: { name: "OPERATOR" } });
  const viewerRole = await prisma.role.findUniqueOrThrow({ where: { name: "VIEWER" } });

  const devHash = await bcrypt.hash("DojsAdmin!2026", 10);
  const opHash = await bcrypt.hash("DojsOperator!2026", 10);
  const viewHash = await bcrypt.hash("DojsViewer!2026", 10);

  const admin = await prisma.user.upsert({
    where: { email: "admin@dojs.local" },
    update: {},
    create: {
      email: "admin@dojs.local",
      name: "System Administrator",
      passwordHash: devHash,
      roleId: adminRole.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "operator@dojs.local" },
    update: {},
    create: {
      email: "operator@dojs.local",
      name: "Release Operator",
      passwordHash: opHash,
      roleId: operatorRole.id,
    },
  });

  await prisma.user.upsert({
    where: { email: "viewer@dojs.local" },
    update: {},
    create: {
      email: "viewer@dojs.local",
      name: "Audit Observer",
      passwordHash: viewHash,
      roleId: viewerRole.id,
    },
  });

  return admin;
}

async function seedJobsAndTasks(adminId: string) {
  const jobSpecs = [
    {
      name: "Monthly Invoice Batch",
      slug: "invoice-batch",
      description: "Generates and archives monthly billing statements idempotently.",
      handler: "invoice_batch",
      queueName: "default",
      priority: 70,
      payload: { region: "all", batchSize: 500, dryRun: false },
    },
    {
      name: "Video Thumbnail Generator",
      slug: "video-thumbnails",
      description: "Extracts keyframes and encodes preview thumbnails for newly uploaded clips.",
      handler: "video_thumbnail",
      queueName: "default",
      priority: 55,
      payload: { resolution: "640x360", frameOffsetSec: 4 },
    },
    {
      name: "Customer CRM Delta Sync",
      slug: "customer-sync",
      description: "Synchronizes modified customer cohorts from external webhooks.",
      handler: "data_sync",
      queueName: "default",
      priority: 60,
      payload: { source: "crm-v2", pageLimit: 250 },
    },
    {
      name: "Bulk Digest Notification",
      slug: "bulk-notify",
      description: "Dispatches batched status notifications over notification channels.",
      handler: "http_webhook",
      queueName: "notifications",
      priority: 40,
      payload: { channel: "ops-digest", template: "daily-summary" },
    },
  ];

  const createdJobs: Record<string, string> = {};
  for (const spec of jobSpecs) {
    const job = await prisma.job.upsert({
      where: { slug: spec.slug },
      update: {},
      create: {
        name: spec.name,
        slug: spec.slug,
        description: spec.description,
        handler: spec.handler,
        queueName: spec.queueName,
        priority: spec.priority,
        payloadJson: spec.payload as Prisma.InputJsonValue,
        retryPolicyJson: {
          maxAttempts: 3,
          backoffType: "EXPONENTIAL",
          baseDelayMs: 2000,
          maxDelayMs: 30000,
        } as Prisma.InputJsonValue,
        timeoutMs: 30000,
        leaseDurationMs: 15000,
        createdById: adminId,
      },
    });
    createdJobs[spec.slug] = job.id;

    await prisma.task.upsert({
      where: { key: `${spec.slug}_task` },
      update: {},
      create: {
        jobId: job.id,
        name: spec.name,
        key: `${spec.slug}_task`,
        description: spec.description,
        handler: spec.handler,
        queueName: spec.queueName,
        priority: spec.priority,
        payloadJson: spec.payload as Prisma.InputJsonValue,
        retryPolicyJson: {
          maxAttempts: 3,
          backoffType: "EXPONENTIAL",
          baseDelayMs: 2000,
          maxDelayMs: 30000,
        } as Prisma.InputJsonValue,
      },
    });
  }

  return createdJobs;
}

async function seedWorkflows(adminId: string) {
  const existing = await prisma.workflow.findUnique({
    where: { slug: "monthly-report-generation" },
  });
  if (existing) return existing;

  const nodes = [
    {
      nodeKey: "fetch_data",
      label: "Fetch Data",
      handler: "fetch_data",
      queueName: "reports",
      priority: 80,
      configPayload: { period: "2026-11", workMs: 700 },
      retryPolicy: { maxAttempts: 4, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 30000 },
      timeoutMs: 30000,
      leaseDurationMs: 12000,
      positionX: 60,
      positionY: 160,
    },
    {
      nodeKey: "process_sales",
      label: "Process Sales Data",
      handler: "process_sales",
      queueName: "reports",
      priority: 75,
      configPayload: { currency: "USD", workMs: 1400 },
      retryPolicy: { maxAttempts: 4, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 30000 },
      timeoutMs: 45000,
      leaseDurationMs: 12000,
      positionX: 340,
      positionY: 60,
    },
    {
      nodeKey: "process_customer",
      label: "Process Customer Data",
      handler: "process_customer",
      queueName: "reports",
      priority: 75,
      configPayload: { includeCohorts: true, workMs: 1500 },
      retryPolicy: { maxAttempts: 4, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 30000 },
      timeoutMs: 45000,
      leaseDurationMs: 12000,
      positionX: 340,
      positionY: 260,
    },
    {
      nodeKey: "merge_data",
      label: "Merge Data",
      handler: "merge_data",
      queueName: "reports",
      priority: 80,
      configPayload: { schemaVersion: 2, workMs: 900 },
      retryPolicy: { maxAttempts: 4, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 30000 },
      timeoutMs: 30000,
      leaseDurationMs: 12000,
      positionX: 640,
      positionY: 160,
    },
    {
      nodeKey: "generate_pdf",
      label: "Generate PDF",
      handler: "generate_pdf",
      queueName: "pdf-render",
      priority: 85,
      configPayload: { format: "A4", workMs: 1200 },
      retryPolicy: { maxAttempts: 4, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 30000 },
      timeoutMs: 60000,
      leaseDurationMs: 15000,
      positionX: 920,
      positionY: 160,
    },
    {
      nodeKey: "send_report",
      label: "Send Report",
      handler: "send_report",
      queueName: "notifications",
      priority: 90,
      configPayload: { recipients: ["finance-ops@example.com"], workMs: 600 },
      retryPolicy: { maxAttempts: 3, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 30000 },
      timeoutMs: 30000,
      leaseDurationMs: 12000,
      positionX: 1180,
      positionY: 160,
    },
  ];

  const edges = [
    { upstreamKey: "fetch_data", downstreamKey: "process_sales", condition: "ON_SUCCESS" as const },
    { upstreamKey: "fetch_data", downstreamKey: "process_customer", condition: "ON_SUCCESS" as const },
    { upstreamKey: "process_sales", downstreamKey: "merge_data", condition: "ON_SUCCESS" as const },
    { upstreamKey: "process_customer", downstreamKey: "merge_data", condition: "ON_SUCCESS" as const },
    { upstreamKey: "merge_data", downstreamKey: "generate_pdf", condition: "ON_SUCCESS" as const },
    { upstreamKey: "generate_pdf", downstreamKey: "send_report", condition: "ON_SUCCESS" as const },
  ];

  const dagHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ nodes, edges }))
    .digest("hex");

  return prisma.$transaction(async (tx) => {
    const wf = await tx.workflow.create({
      data: {
        name: "Monthly Report Generation",
        slug: "monthly-report-generation",
        description:
          "Six-stage parallel financial report DAG: fetch upstream source records, aggregate sales and customer cohorts concurrently across workers, merge validated tables, render binary PDF output, and deliver report receipts.",
        isActive: true,
        latestVersion: 1,
        createdById: adminId,
      },
    });

    const version = await tx.workflowVersion.create({
      data: {
        workflowId: wf.id,
        versionNumber: 1,
        definitionJson: { nodes, edges } as Prisma.InputJsonValue,
        dagHash,
        createdById: adminId,
      },
    });

    const nodeMap = new Map<string, string>();
    for (const node of nodes) {
      const created = await tx.workflowNode.create({
        data: {
          workflowVersionId: version.id,
          nodeKey: node.nodeKey,
          label: node.label,
          handler: node.handler,
          queueName: node.queueName,
          priority: node.priority,
          configPayloadJson: node.configPayload as Prisma.InputJsonValue,
          retryPolicyJson: node.retryPolicy as Prisma.InputJsonValue,
          timeoutMs: node.timeoutMs,
          leaseDurationMs: node.leaseDurationMs,
          positionX: node.positionX,
          positionY: node.positionY,
        },
      });
      nodeMap.set(node.nodeKey, created.id);
    }

    for (const edge of edges) {
      await tx.taskDependency.create({
        data: {
          workflowVersionId: version.id,
          upstreamNodeId: nodeMap.get(edge.upstreamKey)!,
          downstreamNodeId: nodeMap.get(edge.downstreamKey)!,
          condition: edge.condition,
        },
      });
    }

    return wf;
  });
}

async function seedSchedulesAndSettings(adminId: string, monthlyReportId: string, invoiceJobId: string) {
  const existingMonthlySchedule = await prisma.schedule.findFirst({
    where: { workflowId: monthlyReportId },
  });
  if (!existingMonthlySchedule) {
    await prisma.schedule.create({
      data: {
        name: "Monthly Financial Report Cron",
        description: "Runs on the first day of every month at 06:00 UTC.",
        targetType: "WORKFLOW",
        workflowId: monthlyReportId,
        scheduleType: "CRON",
        cronExpression: "0 6 1 * *",
        timezone: "UTC",
        nextRunAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        misfirePolicy: "RUN_ONCE",
        status: "ACTIVE",
        payloadOverrideJson: { period: "2026-12" } as Prisma.InputJsonValue,
        createdById: adminId,
      },
    });
  }

  const existingInvoiceSchedule = await prisma.schedule.findFirst({
    where: { jobId: invoiceJobId },
  });
  if (!existingInvoiceSchedule) {
    await prisma.schedule.create({
      data: {
        name: "30-Minute Invoice Settlement Batch",
        description: "Recurring half-hourly settlement batch paused until billing cutover.",
        targetType: "JOB",
        jobId: invoiceJobId,
        scheduleType: "CRON",
        cronExpression: "*/30 * * * *",
        timezone: "America/New_York",
        nextRunAt: new Date(Date.now() + 30 * 60 * 1000),
        misfirePolicy: "SKIP",
        status: "PAUSED",
        payloadOverrideJson: { batchSize: 250 } as Prisma.InputJsonValue,
        createdById: adminId,
      },
    });
  }

  const defaultSettings: Array<[string, number, string]> = [
    ["heartbeatTimeoutMs", 15000, "Maximum age of last worker heartbeat before marking OFFLINE (ms)"],
    ["defaultLeaseDurationMs", 30000, "Default task lease validity window (ms)"],
    ["watchdogIntervalMs", 2000, "Scheduler watchdog sweep period (ms)"],
    ["reconcileIntervalMs", 5000, "PostgreSQL-to-Redis queue reconciliation period (ms)"],
    ["defaultMaxAttempts", 3, "Default maximum retry attempts before DLQ placement"],
  ];

  for (const [key, val, description] of defaultSettings) {
    await prisma.systemSetting.upsert({
      where: { key },
      update: {},
      create: {
        key,
        valueJson: val as Prisma.InputJsonValue,
        description,
      },
    });
  }
}

async function main() {
  await seedRbac();
  const admin = await seedUsers();
  const jobs = await seedJobsAndTasks(admin.id);
  const monthlyReport = await seedWorkflows(admin.id);
  await seedSchedulesAndSettings(admin.id, monthlyReport.id, jobs["invoice-batch"]);
  console.log("DOJS database seeded successfully.");
}

main()
  .catch((err) => {
    console.error("Database seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
