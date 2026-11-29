import { spawn } from "child_process";
import fs from "fs/promises";
import path from "path";

const API = process.env.API_BASE_URL || "http://127.0.0.1:4000/api/v1";

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function api(route, token, opts = {}) {
  const res = await fetch(`${API}${route}`, {
    ...opts,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(`API ${route} -> HTTP ${res.status}: ${JSON.stringify(json)}`);
  }
  return json.data;
}

async function pollUntil(fn, timeoutMs = 45000, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last.done) return last.value;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms. Last state: ${JSON.stringify(last?.value)}`);
}

async function main() {
  console.log("1. Checking backend /health and signing in as admin...");
  const health = await api("/health");
  assert(health.postgres === true && health.redis === true, "PG and Redis must both be healthy");

  const login = await api("/auth/login", null, {
    method: "POST",
    body: JSON.stringify({ email: "admin@dojs.local", password: "DojsAdmin!2026" }),
  });
  const token = login.accessToken;

  // Spawn two independent worker OS processes
  const rootDir = path.resolve(import.meta.dirname, "..");
  const spawnWorker = (name) =>
    spawn("node", ["worker/dist/index.js"], {
      cwd: rootDir,
      env: {
        ...process.env,
        WORKER_NAME: name,
        WORKER_CONCURRENCY: "2",
        WORKER_HEARTBEAT_INTERVAL_MS: "1500",
        WORKER_POLL_FALLBACK_INTERVAL_MS: "500",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

  const wAlpha = spawnWorker("worker-alpha");
  const wBeta = spawnWorker("worker-beta");
  const procs = new Map([
    ["worker-alpha", wAlpha],
    ["worker-beta", wBeta],
  ]);

  try {
    console.log("2. Waiting for worker-alpha and worker-beta registration...");
    await pollUntil(async () => {
      const workers = await api("/workers", token);
      const alpha = workers.find((w) => w.workerCode === "worker-alpha" && w.status !== "OFFLINE");
      const beta = workers.find((w) => w.workerCode === "worker-beta" && w.status !== "OFFLINE");
      return { done: Boolean(alpha && beta), value: { alpha: alpha?.status, beta: beta?.status } };
    }, 20000);
    console.log("   Both independent workers registered ONLINE.");

    // Scenario A: Monthly Report Generation DAG
    console.log("3. Running Monthly Report Generation DAG across distributed workers...");
    const workflows = await api("/workflows", token);
    const monthly = workflows.find((w) => w.slug === "monthly-report-generation");
    assert(monthly, "monthly-report-generation workflow must be seeded");

    const triggerRes = await api(`/workflows/${monthly.id}/trigger`, token, {
      method: "POST",
      body: JSON.stringify({ inputPayload: { period: "2026-11" } }),
    });

    const settledMonthly = await pollUntil(async () => {
      const detail = await api(`/executions/${triggerRes.id}`, token);
      return { done: detail.status === "COMPLETED" || detail.status === "FAILED", value: detail };
    }, 45000);

    assert(settledMonthly.status === "COMPLETED", `Expected COMPLETED, got ${settledMonthly.status}`);
    assert(settledMonthly.taskRuns.length === 6, "Monthly Report must have 6 task stages");
    const pdfTask = settledMonthly.taskRuns.find((t) => t.taskKey === "generate_pdf");
    assert(pdfTask?.outputPayloadJson?.artifactFile, "PDF generator must output artifact filename");
    const pdfPath = path.join(rootDir, "backend", "artifacts", pdfTask.outputPayloadJson.artifactFile);
    const pdfHead = (await fs.readFile(pdfPath, "utf8")).slice(0, 8);
    assert(pdfHead.startsWith("%PDF-1.4"), `Generated PDF must start with %PDF-1.4, got ${pdfHead}`);
    console.log(`   Monthly Report COMPLETED (${settledMonthly.executionCode}); PDF verified: ${pdfTask.outputPayloadJson.artifactFile}`);

    // Scenario B: Crash Recovery + Heartbeat Watchdog + Lease Expiration
    console.log("4. Testing mid-task worker crash recovery & lease handoff...");
    await api("/settings", token, {
      method: "PATCH",
      body: JSON.stringify({ heartbeatTimeoutMs: 4000, watchdogIntervalMs: 1000 }),
    });

    const crashJob = await api("/jobs", token, {
      method: "POST",
      body: JSON.stringify({
        name: `Crash Recovery Verification ${Date.now()}`,
        handler: "noop",
        queueName: "default",
        priority: 95,
        leaseDurationMs: 4000,
        timeoutMs: 25000,
        retryPolicy: { maxAttempts: 3, backoffType: "FIXED", baseDelayMs: 500, maxDelayMs: 5000 },
        payload: { hangMs: 6500, workMs: 200 },
      }),
    });

    const crashExec = await api(`/jobs/${crashJob.id}/run`, token, { method: "POST", body: "{}" });

    const claimedInfo = await pollUntil(async () => {
      const detail = await api(`/executions/${crashExec.id}`, token);
      const tr = detail.taskRuns[0];
      const lease = tr?.leases?.find((l) => l.status === "ACTIVE");
      return {
        done: Boolean(lease?.worker?.workerCode),
        value: { workerCode: lease?.worker?.workerCode, fencingToken: lease?.fencingToken },
      };
    }, 15000, 200);

    console.log(`   Task claimed by ${claimedInfo.workerCode} (fence=${claimedInfo.fencingToken}); killing process now...`);
    procs.get(claimedInfo.workerCode).kill("SIGKILL");

    const recoveredExec = await pollUntil(async () => {
      const detail = await api(`/executions/${crashExec.id}`, token);
      return { done: detail.status === "COMPLETED" || detail.status === "DEAD_LETTER", value: detail };
    }, 35000, 500);

    assert(recoveredExec.status === "COMPLETED", `Recovered run expected COMPLETED, got ${recoveredExec.status}`);
    const attempts = recoveredExec.taskRuns[0].attempts;
    assert(attempts.length >= 2, `Expected >=2 attempts across crash recovery, got ${attempts.length}`);
    assert(attempts[0].status === "LEASE_EXPIRED", `Attempt 1 must be LEASE_EXPIRED, got ${attempts[0].status}`);
    assert(attempts[attempts.length - 1].status === "SUCCEEDED", "Final attempt must SUCCEED on surviving worker");
    assert(
      attempts[attempts.length - 1].worker.workerCode !== claimedInfo.workerCode,
      "Surviving worker must be different from killed worker",
    );
    console.log(
      `   Recovery verified: attempt 1 (${attempts[0].status} on ${claimedInfo.workerCode}, fence=${attempts[0].fencingToken}) -> attempt ${attempts.length} (${attempts[attempts.length - 1].status} on ${attempts[attempts.length - 1].worker.workerCode}, fence=${attempts[attempts.length - 1].fencingToken})`,
    );

    // Restore normal heartbeat timeout
    await api("/settings", token, {
      method: "PATCH",
      body: JSON.stringify({ heartbeatTimeoutMs: 15000, watchdogIntervalMs: 2000 }),
    });

    // Scenario C: Exponential Retries -> Dead-Letter Queue -> Replay
    console.log("5. Testing retry exhaustion -> Dead-Letter Queue -> Replay recovery...");
    const dlqJob = await api("/jobs", token, {
      method: "POST",
      body: JSON.stringify({
        name: `DLQ Replay Verification ${Date.now()}`,
        handler: "noop",
        queueName: "default",
        retryPolicy: { maxAttempts: 2, backoffType: "EXPONENTIAL", baseDelayMs: 500, maxDelayMs: 2000 },
        payload: { simulateFail: true, workMs: 120 },
      }),
    });

    const dlqExec = await api(`/jobs/${dlqJob.id}/run`, token, { method: "POST", body: "{}" });
    const deadSettled = await pollUntil(async () => {
      const d = await api(`/executions/${dlqExec.id}`, token);
      return { done: d.status === "DEAD_LETTER", value: d };
    }, 20000);
    assert(deadSettled.taskRuns[0].attemptCount === 2, "Expected 2 exhausted attempts before DLQ");

    const dlqItems = await api("/dlq?status=UNRESOLVED", token);
    const dlqRecord = dlqItems.find((r) => r.taskRunId === deadSettled.taskRuns[0].id);
    assert(dlqRecord, "Unresolved DLQ record must exist");

    await api(`/dlq/${dlqRecord.id}/replay`, token, {
      method: "POST",
      body: JSON.stringify({ payloadOverride: { simulateFail: false } }),
    });

    const replayedSettled = await pollUntil(async () => {
      const d = await api(`/executions/${dlqExec.id}`, token);
      return { done: d.status === "COMPLETED", value: d };
    }, 20000);
    assert(replayedSettled.status === "COMPLETED", "Replayed DLQ run must finish COMPLETED");
    console.log("   Retry backoff, DLQ archival, and replay recovery verified.");

    // Scenario D: Delayed Schedule Auto-Trigger
    console.log("6. Testing Scheduler delayed execution trigger...");
    const schedJob = await api("/jobs", token, {
      method: "POST",
      body: JSON.stringify({
        name: `Scheduled Delay Test ${Date.now()}`,
        handler: "noop",
        queueName: "default",
        payload: { workMs: 120 },
      }),
    });
    const schedule = await api("/schedules", token, {
      method: "POST",
      body: JSON.stringify({
        name: `Delayed One-Shot ${Date.now()}`,
        targetType: "JOB",
        jobId: schedJob.id,
        scheduleType: "DELAYED",
        runAt: new Date(Date.now() + 2500).toISOString(),
      }),
    });

    await pollUntil(async () => {
      const list = await api("/schedules", token);
      const found = list.find((s) => s.id === schedule.id);
      return { done: found?.status === "COMPLETED" && Boolean(found.lastRunAt), value: found };
    }, 15000);
    console.log("   Delayed schedule fired and completed via Scheduler daemon.");

    console.log("\nALL DISTRIBUTED VERIFICATION SCENARIOS PASSED!");
  } finally {
    for (const p of procs.values()) {
      if (!p.killed) {
        p.kill("SIGTERM");
      }
    }
  }
}

main().catch((err) => {
  console.error("Distributed verification FAILED:", err);
  process.exit(1);
});
