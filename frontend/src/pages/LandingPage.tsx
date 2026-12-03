import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  GitBranch,
  Layers,
  Lock,
  Moon,
  Play,
  RefreshCw,
  ShieldCheck,
  Sun,
  Terminal,
  Zap,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useTheme } from "../store/themeStore";

const PIPELINE_STAGES = [
  { key: "fetch_data", label: "01  fetch_data", queue: "default", note: "Root task · SKIP LOCKED" },
  { key: "process_sales", label: "02a process_sales", queue: "reports", note: "Parallel · worker-alpha" },
  { key: "process_customer", label: "02b process_customer", queue: "reports", note: "Parallel · worker-beta" },
  { key: "merge_data", label: "03  merge_data", queue: "reports", note: "Joins parallel branches" },
  { key: "generate_pdf", label: "04  generate_pdf", queue: "pdf-render", note: "Emits %PDF-1.4 artifact" },
  { key: "send_report", label: "05  send_report", queue: "notifications", note: "Finalizes & streams Socket.IO" },
];

const CURL_SNIPPET = `curl -X POST http://localhost:4000/api/v1/workflows/monthly-report/trigger \\
  -H "Authorization: Bearer $DOJS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"inputPayload": {"period": "2026-11"}}'`;

const TS_SNIPPET = `const run = await fetch("http://localhost:4000/api/v1/workflows/monthly-report/trigger", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${token}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ inputPayload: { period: "2026-11" } }),
}).then((r) => r.json());`;

export function LandingPage() {
  const token = useAuthStore((s) => s.accessToken);
  const { theme, toggleTheme } = useTheme();
  const [lang, setLang] = useState<"curl" | "ts">("curl");
  const [copied, setCopied] = useState(false);

  const snippet = lang === "curl" ? CURL_SNIPPET : TS_SNIPPET;

  const handleCopy = () => {
    void navigator.clipboard.writeText(snippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="min-h-screen antialiased transition-colors duration-200"
      style={{ color: "var(--text-primary)" }}
    >
      {/* Top Product Navbar */}
      <header
        className="sticky top-0 z-30 backdrop-blur-md"
        style={{
          backgroundColor: "var(--bg-surface-1)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl font-mono-num text-[14px] font-bold"
              style={{ backgroundColor: "var(--accent)", color: "#fff" }}
            >
              D
            </div>
            <span className="text-[16px] font-semibold tracking-[-0.02em]">DOJS</span>
          </div>

          <div className="hidden items-center gap-6 md:flex">
            <a
              href="http://localhost:4000/api/v1/docs/"
              target="_blank"
              rel="noreferrer"
              className="text-[13.5px] font-medium transition-opacity hover:opacity-100 opacity-80"
              style={{ color: "var(--text-primary)" }}
            >
              API Docs
            </a>
            <Link
              to="/executions"
              className="text-[13.5px] font-medium transition-opacity hover:opacity-100 opacity-80"
              style={{ color: "var(--text-primary)" }}
            >
              Runs
            </Link>
            <Link
              to="/workflows/new"
              className="text-[13.5px] font-medium transition-opacity hover:opacity-100 opacity-80"
              style={{ color: "var(--text-primary)" }}
            >
              DAG Builder
            </Link>
          </div>

          <nav className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="dojs-btn text-[12.5px] py-1.5 px-3"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              {theme === "dark" ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
              <span className="hidden sm:inline">{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <Link to="/console" className="dojs-btn dojs-btn-primary text-[13px] font-medium">
              <span>{token ? "Control Plane" : "Sign in"}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section (Apple-style centered typography & pill CTAs) */}
      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:py-20">
        <div className="mx-auto max-w-3xl text-center space-y-4 pb-12">
          <h1 className="text-[42px] font-semibold tracking-[-0.03em] sm:text-[56px] leading-[1.08]">
            DOJS
          </h1>
          <p
            className="mx-auto max-w-2xl text-[19px] font-normal tracking-[-0.01em] sm:text-[22px] leading-[1.35]"
            style={{ color: "var(--text-secondary)" }}
          >
            Durable distributed orchestration with the speed of Redis and the reliability of PostgreSQL.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              to="/console"
              className="dojs-btn dojs-btn-primary px-5 py-2.5 text-[14.5px] font-normal"
              style={{ backgroundColor: "#0071e3", borderColor: "#0071e3", color: "#ffffff" }}
            >
              <span>Open Control Plane</span>
            </Link>
            <Link
              to="/workflows/new"
              className="dojs-btn px-5 py-2.5 text-[14.5px] font-normal"
              style={{
                backgroundColor: "transparent",
                borderColor: "#0071e3",
                color: "#0071e3",
              }}
            >
              <span>Build DAG</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-6">

            {/* Developer API Snippet */}
            <div className="surface-panel overflow-hidden">
              <div
                className="flex items-center justify-between px-3.5 py-2"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <div className="flex items-center gap-1.5">
                  <Terminal size={13} style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => setLang("curl")}
                    className="rounded px-2 py-0.5 font-mono-num text-[11px] font-medium"
                    style={{
                      backgroundColor: lang === "curl" ? "var(--bg-surface-2)" : "transparent",
                      color: lang === "curl" ? "var(--text-primary)" : "var(--text-muted)",
                    }}
                  >
                    cURL
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang("ts")}
                    className="rounded px-2 py-0.5 font-mono-num text-[11px] font-medium"
                    style={{
                      backgroundColor: lang === "ts" ? "var(--bg-surface-2)" : "transparent",
                      color: lang === "ts" ? "var(--text-primary)" : "var(--text-muted)",
                    }}
                  >
                    TypeScript
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono-num text-[11px] hover:opacity-80"
                  style={{ color: "var(--text-muted)" }}
                >
                  {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <pre
                className="p-4 font-mono-num text-[12px] leading-relaxed whitespace-pre-wrap break-words"
                style={{ color: "var(--text-secondary)" }}
              >
                <code>{snippet}</code>
              </pre>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "State Store", value: "PostgreSQL" },
                { label: "Queue Bus", value: "Redis + BullMQ" },
                { label: "Recovery", value: "Fenced Leases" },
              ].map((stat) => (
                <div key={stat.label} className="surface-panel p-3.5 text-center">
                  <div className="text-[11px] uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    {stat.label}
                  </div>
                  <div className="mt-1 text-[13.5px] font-semibold">{stat.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Live Vertical Slice DAG Card */}
          <div className="lg:col-span-6">
            <div className="surface-panel p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <div className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    Production Vertical Slice
                  </div>
                  <div className="text-[15px] font-semibold tracking-[-0.01em]">
                    Monthly Report Generation DAG
                  </div>
                </div>
                <span
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono-num text-[11px]"
                  style={{
                    backgroundColor: "var(--ok-bg)",
                    color: "var(--ok-fg)",
                    border: "1px solid var(--ok-border)",
                  }}
                >
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span>6 Stages</span>
                </span>
              </div>

              <div className="space-y-2">
                {PIPELINE_STAGES.map((stage) => (
                  <div
                    key={stage.key}
                    className="surface-raised flex items-center justify-between gap-3 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="font-mono-num text-[12.5px] font-medium" style={{ color: "var(--text-primary)" }}>
                        {stage.label}
                      </div>
                      <div className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                        {stage.note}
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-md px-2 py-0.5 font-mono-num text-[11px]"
                      style={{
                        backgroundColor: "var(--bg-surface-1)",
                        color: "var(--text-secondary)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      {stage.queue}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Bento Infrastructure Grid */}
        <section
          className="mt-20 pt-14"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="mb-8 text-center">
            <h2 className="text-[24px] font-semibold tracking-[-0.02em]">Core Architecture</h2>
            <p className="mt-1 text-[14.5px]" style={{ color: "var(--text-secondary)" }}>
              Built for durability, concurrency safety, and zero lost jobs.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: Database,
              title: "Authoritative PostgreSQL",
              desc: "21-table Prisma schema storing jobs, versioned DAGs, task attempts, leases, and audit trails.",
            },
            {
              icon: Lock,
              title: "Fenced Lease Execution",
              desc: "Workers claim tasks atomically with FOR UPDATE SKIP LOCKED and monotonic fencing tokens.",
            },
            {
              icon: RefreshCw,
              title: "Automatic Crash Recovery",
              desc: "Heartbeat watchdog expires stale leases on worker loss and safely requeues interrupted tasks.",
            },
            {
              icon: Layers,
              title: "Redis & BullMQ Dispatch",
              desc: "Multi-queue dispatch with automatic PostgreSQL-to-Redis reconciliation if Redis drops.",
            },
            {
              icon: Cpu,
              title: "Independent Worker Fleet",
              desc: "Run multiple isolated Node.js worker processes with graceful drain, resume, and concurrency limits.",
            },
            {
              icon: ShieldCheck,
              title: "RBAC & Dead-Letter Replay",
              desc: "JWT auth, Admin/Operator/Viewer roles, and DLQ inspection with JSON payload override replay.",
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="surface-panel flex h-full flex-col p-6">
                <Icon size={18} style={{ color: "var(--accent)" }} aria-hidden="true" />
                <h2 className="mt-3 text-[15px] font-semibold">{item.title}</h2>
                <p className="mt-1.5 text-[13.5px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {item.desc}
                </p>
              </div>
            );
          })}
          </div>
        </section>

        {/* Before vs After Comparison */}
        <section
          className="mt-20 pt-14"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="mb-8 text-center">
            <h2 className="text-[24px] font-semibold tracking-[-0.02em]">Why DOJS</h2>
            <p className="mt-1 text-[14.5px]" style={{ color: "var(--text-secondary)" }}>
              Replace fragile scripts with durable, observable execution.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div
            className="surface-panel p-5"
            style={{ borderColor: "var(--err-border)" }}
          >
            <div className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--err-fg)" }}>
              Without DOJS
            </div>
            <h2 className="mt-1 text-[16px] font-semibold">Fragile cron scripts &amp; ad-hoc queues</h2>
            <ul className="mt-3 space-y-2 text-[13px]" style={{ color: "var(--text-secondary)" }}>
              <li>• Server crashes silently drop in-flight background jobs</li>
              <li>• Multiple workers accidentally claim and duplicate the same task</li>
              <li>• Manual glue code for retries, backoff, and partial DAG failures</li>
              <li>• Zero visibility into which step stalled or why it failed</li>
            </ul>
          </div>

          <div
            className="surface-panel p-5"
            style={{ borderColor: "var(--ok-border)" }}
          >
            <div className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--ok-fg)" }}>
              With DOJS
            </div>
            <h2 className="mt-1 text-[16px] font-semibold">Durable DAG orchestration</h2>
            <ul className="mt-3 space-y-2 text-[13px]" style={{ color: "var(--text-secondary)" }}>
              <li>• PostgreSQL persists every run, task attempt, lease, and log</li>
              <li>• <code className="font-mono-num">FOR UPDATE SKIP LOCKED</code> + fencing tokens prevent split-brain writes</li>
              <li>• Watchdog reclaims expired leases automatically on worker crash</li>
              <li>• Live Control Plane with React Flow DAGs, Gantt timelines, and DLQ replay</li>
            </ul>
          </div>
          </div>
        </section>

        {/* Bottom CTA & Footer */}
        <footer
          className="mt-16 flex flex-wrap items-center justify-between gap-4 pt-8 pb-6"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div>
            <div className="text-[15px] font-semibold">Ready to inspect live orchestration?</div>
            <div className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
              Jump behind the ops to trigger workflows, monitor workers, and replay dead-letter tasks.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link to="/console" className="dojs-btn dojs-btn-primary text-[13px]">
              <span>Open Control Plane</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
            <Link to="/workflows/new" className="dojs-btn text-[13px]">
              <span>DAG Builder</span>
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
