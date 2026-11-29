import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

export class TaskExecutionError extends Error {
  public readonly failureClass: "RETRYABLE" | "NON_RETRYABLE";

  constructor(message: string, failureClass: "RETRYABLE" | "NON_RETRYABLE" = "RETRYABLE") {
    super(message);
    this.failureClass = failureClass;
  }
}

export interface HandlerExecutionContext {
  executionCode: string;
  taskKey: string;
  handler: string;
  attemptNumber: number;
  fencingToken: number;
  idempotencyKey: string | null;
  inputPayload: Record<string, unknown>;
  upstreamOutputs: Record<string, unknown>;
  log: (level: "INFO" | "WARN" | "ERROR", message: string) => Promise<void>;
  signal: AbortSignal;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new TaskExecutionError("Execution aborted", "RETRYABLE"));
      return;
    }
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new TaskExecutionError("Execution timed out or lease lost", "RETRYABLE"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function buildMinimalPdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const contentOps = [
    "BT",
    "/F1 12 Tf",
    "50 750 Td",
    "16 TL",
    ...lines.map((line, i) => (i === 0 ? `(${esc(line)}) Tj` : `T* (${esc(line)}) Tj`)),
    "ET",
  ].join("\n");

  const objs = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${Buffer.byteLength(contentOps, "utf8")} >> stream\n${contentOps}\nendstream endobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(out, "utf8"));
    out += obj;
  }
  const xrefPos = Buffer.byteLength(out, "utf8");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    out += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(out, "utf8");
}

export async function runTaskHandler(ctx: HandlerExecutionContext): Promise<Record<string, unknown>> {
  const p = ctx.inputPayload;
  const workMs = typeof p.workMs === "number" ? Math.max(50, Math.min(30000, p.workMs)) : 500;

  if (typeof p.hangMs === "number" && p.hangMs > 0) {
    await ctx.log("WARN", `Simulating stall for ${p.hangMs}ms`);
    await sleepAbortable(p.hangMs, ctx.signal);
  }

  await sleepAbortable(workMs, ctx.signal);

  if (p.simulateFail === true || (typeof p.failUntilAttempt === "number" && ctx.attemptNumber < p.failUntilAttempt)) {
    const failureClass = p.nonRetryable === true ? "NON_RETRYABLE" : "RETRYABLE";
    throw new TaskExecutionError(
      `Injected ${failureClass} failure on attempt ${ctx.attemptNumber} for ${ctx.taskKey}`,
      failureClass,
    );
  }

  switch (ctx.handler) {
    case "fetch_data": {
      const period = String(p.period ?? "2026-11");
      const salesRecords = [
        { region: "NA", orders: 412, revenueUsd: 184250 },
        { region: "EU", orders: 298, revenueUsd: 132900 },
        { region: "APAC", orders: 245, revenueUsd: 118400 },
      ];
      const customerRecords = [
        { tier: "enterprise", active: 84, churned: 1, nrr: 1.14 },
        { tier: "growth", active: 392, churned: 8, nrr: 1.06 },
      ];
      await ctx.log("INFO", `Fetched ${salesRecords.length} sales regions and ${customerRecords.length} customer tiers for ${period}`);
      return { period, fetchedAt: new Date().toISOString(), salesRecords, customerRecords };
    }

    case "process_sales": {
      const fetchOut = (ctx.upstreamOutputs.fetch_data as Record<string, unknown>) ?? {};
      const rows = Array.isArray(fetchOut.salesRecords)
        ? (fetchOut.salesRecords as Array<{ region: string; orders: number; revenueUsd: number }>)
        : [{ region: "NA", orders: 100, revenueUsd: 50000 }];
      const totalRevenueUsd = rows.reduce((s, r) => s + r.revenueUsd, 0);
      const totalOrders = rows.reduce((s, r) => s + r.orders, 0);
      await ctx.log("INFO", `Aggregated sales metrics: ${totalOrders} orders, $${totalRevenueUsd} revenue`);
      return { totalOrders, totalRevenueUsd, regions: rows.length, schemaVersion: 2 };
    }

    case "process_customer": {
      const fetchOut = (ctx.upstreamOutputs.fetch_data as Record<string, unknown>) ?? {};
      const cohorts = Array.isArray(fetchOut.customerRecords)
        ? (fetchOut.customerRecords as Array<{ tier: string; active: number; churned: number; nrr: number }>)
        : [{ tier: "growth", active: 250, churned: 5, nrr: 1.05 }];
      const activeCustomers = cohorts.reduce((s, c) => s + c.active, 0);
      const churnedCustomers = cohorts.reduce((s, c) => s + c.churned, 0);
      await ctx.log("INFO", `Processed customer cohorts: ${activeCustomers} active, ${churnedCustomers} churned`);
      return { activeCustomers, churnedCustomers, cohorts: cohorts.length, schemaVersion: 2 };
    }

    case "merge_data": {
      const sales = (ctx.upstreamOutputs.process_sales as Record<string, unknown>) ?? {};
      const customer = (ctx.upstreamOutputs.process_customer as Record<string, unknown>) ?? {};
      await ctx.log(
        "INFO",
        `Merged upstream summaries (revenue=$${sales.totalRevenueUsd ?? 0}, activeCustomers=${customer.activeCustomers ?? 0})`,
      );
      return {
        mergedAt: new Date().toISOString(),
        period: p.period ?? "2026-11",
        totalOrders: sales.totalOrders ?? 0,
        totalRevenueUsd: sales.totalRevenueUsd ?? 0,
        activeCustomers: customer.activeCustomers ?? 0,
        churnedCustomers: customer.churnedCustomers ?? 0,
      };
    }

    case "generate_pdf": {
      const merged = (ctx.upstreamOutputs.merge_data as Record<string, unknown>) ?? {};
      const artifactsDir =
        process.env.ARTIFACTS_DIR ||
        path.resolve(__dirname, "../../../backend/artifacts");
      await fs.mkdir(artifactsDir, { recursive: true });
      const fileName = `${ctx.executionCode}_monthly_report.pdf`;
      const outPath = path.join(artifactsDir, fileName);

      const pdfBytes = buildMinimalPdf([
        `DOJS Monthly Financial Report - Execution ${ctx.executionCode}`,
        `Period: ${String(merged.period ?? p.period ?? "2026-11")}`,
        `Total Orders: ${String(merged.totalOrders ?? 0)}`,
        `Total Revenue USD: $${String(merged.totalRevenueUsd ?? 0)}`,
        `Active Customers: ${String(merged.activeCustomers ?? 0)}`,
        `Generated At: ${new Date().toISOString()}`,
      ]);

      await fs.writeFile(outPath, pdfBytes);
      const sha256 = crypto.createHash("sha256").update(pdfBytes).digest("hex");
      await ctx.log("INFO", `Rendered PDF artifact ${fileName} (${pdfBytes.byteLength} bytes, sha256=${sha256.slice(0, 12)})`);
      return { artifactFile: fileName, bytes: pdfBytes.byteLength, sha256 };
    }

    case "send_report": {
      const pdf = (ctx.upstreamOutputs.generate_pdf as Record<string, unknown>) ?? {};
      const recipients = Array.isArray(p.recipients) ? p.recipients : ["ops@example.com"];
      await ctx.log("INFO", `Delivered report ${String(pdf.artifactFile ?? "report.pdf")} to ${recipients.join(", ")}`);
      return {
        delivered: true,
        recipients,
        artifactFile: pdf.artifactFile ?? null,
        deliveredAt: new Date().toISOString(),
      };
    }

    default: {
      await ctx.log("INFO", `Executed handler '${ctx.handler}' cleanly (attempt ${ctx.attemptNumber})`);
      return {
        handler: ctx.handler,
        idempotencyKey: ctx.idempotencyKey,
        completedAt: new Date().toISOString(),
        echo: p,
      };
    }
  }
}
