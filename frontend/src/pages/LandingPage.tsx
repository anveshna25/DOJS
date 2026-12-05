import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDown,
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
  XCircle,
  Zap,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useTheme } from "../store/themeStore";

const DEMO_WORKFLOWS = [
  {
    id: "monthly-report",
    name: "Monthly Report Generation",
    stages: [
      { key: "fetch_data", label: "01  fetch_data", queue: "default", note: "Root task · SKIP LOCKED" },
      { key: "process_sales", label: "02a process_sales", queue: "reports", note: "Parallel · worker-alpha" },
      { key: "process_customer", label: "02b process_customer", queue: "reports", note: "Parallel · worker-beta" },
      { key: "merge_data", label: "03  merge_data", queue: "reports", note: "Joins parallel branches" },
      { key: "generate_pdf", label: "04  generate_pdf", queue: "pdf-render", note: "Emits %PDF-1.4 artifact" },
      { key: "send_report", label: "05  send_report", queue: "notifications", note: "Finalizes & streams Socket.IO" },
    ],
  },
  {
    id: "invoice-batch",
    name: "Monthly Invoice Batch",
    stages: [
      { key: "load_accounts", label: "01  load_accounts", queue: "default", note: "Fetches active billing accounts" },
      { key: "calc_usage", label: "02  calc_usage", queue: "reports", note: "Computes metered usage" },
      { key: "render_invoices", label: "03  render_invoices", queue: "pdf-render", note: "Generates PDF invoices" },
      { key: "dispatch_emails", label: "04  dispatch_emails", queue: "notifications", note: "Sends receipts via webhook" },
    ],
  },
  {
    id: "video-pipeline",
    name: "Video Thumbnail Pipeline",
    stages: [
      { key: "ingest_video", label: "01  ingest_video", queue: "default", note: "Validates uploaded media" },
      { key: "extract_frames", label: "02a extract_frames", queue: "default", note: "Parallel · frame sampling" },
      { key: "transcode_hls", label: "02b transcode_hls", queue: "default", note: "Parallel · adaptive bitrate" },
      { key: "publish_cdn", label: "03  publish_cdn", queue: "notifications", note: "Updates asset metadata" },
    ],
  },
] as const;

const API_TABS = [
  {
    id: "trigger",
    label: "Trigger DAG",
    code: `curl -X POST http://localhost:4000/api/v1/workflows/monthly-report/trigger \\
  -H "Authorization: Bearer $DOJS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"inputPayload": {"period": "2026-11"}}'`,
  },
  {
    id: "job",
    label: "Create Job",
    code: `curl -X POST http://localhost:4000/api/v1/jobs \\
  -H "Authorization: Bearer $DOJS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"name": "Invoice Batch", "handler": "invoice_batch", "maxAttempts": 3}'`,
  },
  {
    id: "dlq",
    label: "Replay DLQ",
    code: `curl -X POST http://localhost:4000/api/v1/dlq/$DLQ_ID/replay \\
  -H "Authorization: Bearer $DOJS_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"payloadOverride": {"simulateFail": false}}'`,
  },
  {
    id: "health",
    label: "Health Probe",
    code: `curl http://localhost:4000/api/v1/health
# -> {"ok":true,"data":{"service":"dojs-backend","status":"healthy","postgres":true,"redis":true}}`,
  },
] as const;

const RECOVERY_STEPS = [
  {
    step: 1,
    title: "1. Workflow runs",
    badge: "RUNNING · fence=1",
    tone: "var(--active-fg)",
    bg: "var(--active-bg)",
    border: "var(--active-border)",
    console: [
      "[scheduler] Dispatched task fetch_data -> queue:default",
      "[worker-alpha] Claimed task via FOR UPDATE SKIP LOCKED (fence=1)",
      "[worker-alpha] Lease acquired (30s TTL), streaming 2s heartbeats...",
    ],
  },
  {
    step: 2,
    title: "2. Worker crashes (SIGKILL)",
    badge: "LEASE_EXPIRED · OFFLINE",
    tone: "var(--err-fg)",
    bg: "var(--err-bg)",
    border: "var(--err-border)",
    console: [
      "[worker-alpha] Process killed mid-execution (SIGKILL)",
      "[watchdog] Heartbeat missed >15s -> marking worker-alpha OFFLINE",
      "[watchdog] Expired lease (fence=1) -> transition task to RETRYING",
    ],
  },
  {
    step: 3,
    title: "3. It recovers automatically",
    badge: "SUCCEEDED · fence=2",
    tone: "var(--ok-fg)",
    bg: "var(--ok-bg)",
    border: "var(--ok-border)",
    console: [
      "[reconciler] Requeued attempt 2 to BullMQ",
      "[worker-beta] Claimed attempt 2 with monotonic fence=2",
      "[worker-beta] Completed cleanly; stale fence=1 writes rejected",
    ],
  },
];

export function LandingPage() {
  const token = useAuthStore((s) => s.accessToken);
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<(typeof API_TABS)[number]["id"]>("trigger");
  const [activeDemoWf, setActiveDemoWf] = useState<(typeof DEMO_WORKFLOWS)[number]["id"]>("monthly-report");
  const [copied, setCopied] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState(0);

  const currentTab = API_TABS.find((t) => t.id === activeTab) ?? API_TABS[0];
  const currentDemoWf = DEMO_WORKFLOWS.find((w) => w.id === activeDemoWf) ?? DEMO_WORKFLOWS[0];
  const currentRecovery = RECOVERY_STEPS[recoveryStep];

  const handleCopy = () => {
    void navigator.clipboard.writeText(currentTab.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="min-h-screen antialiased transition-colors duration-200" style={{ color: "var(--text-primary)" }}>
      {/* Sticky Top Navbar (DOSS + Temporal style) */}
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

          <nav className="hidden items-center gap-6 md:flex">
            <a href="#how-it-works" className="text-[13.5px] font-medium opacity-80 hover:opacity-100">
              How It Works
            </a>
            <a href="#architecture" className="text-[13.5px] font-medium opacity-80 hover:opacity-100">
              Architecture
            </a>
            <a href="#capabilities" className="text-[13.5px] font-medium opacity-80 hover:opacity-100">
              Capabilities
            </a>
            <a
              href={`${import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1"}/docs/`}
              target="_blank"
              rel="noreferrer"
              className="text-[13.5px] font-medium opacity-80 hover:opacity-100"
            >
              API Docs
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="dojs-btn text-[12.5px] py-1.5 px-3"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
              <span className="hidden sm:inline">{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
            <Link to="/console" className="dojs-btn dojs-btn-primary text-[13px] font-medium">
              <span>{token ? "Open Console" : "Sign in"}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:py-20">
        {/* Centered Apple/DOSS Hero */}
        <div className="mx-auto max-w-3xl text-center space-y-5 pb-14">
          <div
            className="inline-flex items-center gap-2 rounded-full px-3.5 py-1 font-mono-num text-[11px] font-medium uppercase tracking-wider"
            style={{
              backgroundColor: "var(--accent-soft-bg)",
              color: "var(--accent)",
              border: "1px solid var(--accent-soft-border)",
            }}
          >
            <Zap size={12} aria-hidden="true" />
            <span>Job Scheduling · DAG Workflows · Distributed Workers</span>
          </div>

          <h1 className="text-[40px] font-bold tracking-[-0.035em] sm:text-[56px] leading-[1.06]">
            Schedule reliably.{" "}
            <span style={{ color: "var(--accent)" }}>Execute in parallel.</span>
          </h1>

          <p
            className="mx-auto max-w-2xl text-[18px] font-normal tracking-[-0.01em] sm:text-[20px] leading-[1.45]"
            style={{ color: "var(--text-secondary)" }}
          >
            Coordinate multi-step DAGs, cron schedules, and background tasks across independent
            worker processes—backed by PostgreSQL state and automatic lease recovery.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link to="/console" className="dojs-btn dojs-btn-primary px-5 py-2.5 text-[14px]">
              <Play size={14} aria-hidden="true" />
              <span>Open Control Plane</span>
            </Link>
            <Link to="/workflows/new" className="dojs-btn px-5 py-2.5 text-[14px]">
              <GitBranch size={14} aria-hidden="true" />
              <span>Build DAG Workflow</span>
            </Link>
            <a href="#how-it-works" className="dojs-btn px-5 py-2.5 text-[14px]">
              <span>How It Works</span>
              <ArrowDown size={14} aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* 2-Column Hero Showcase: Interactive API Tabs + 6-Stage DAG */}
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-4">
            <div className="surface-panel overflow-hidden">
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                style={{ borderBottom: "1px solid var(--border-subtle)" }}
              >
                <div className="flex flex-wrap items-center gap-1">
                  <Terminal size={13} className="mr-1" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
                  {API_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className="rounded-md px-2.5 py-1 font-mono-num text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: activeTab === tab.id ? "var(--accent-soft-bg)" : "transparent",
                        color: activeTab === tab.id ? "var(--accent)" : "var(--text-muted)",
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 font-mono-num text-[11px] hover:opacity-80"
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
                <code>{currentTab.code}</code>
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

          <div className="lg:col-span-6">
            <div className="surface-panel p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    Demo Workflows
                  </div>
                  <div className="text-[15px] font-semibold">{currentDemoWf.name}</div>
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
                  <span>{currentDemoWf.stages.length} Stages</span>
                </span>
              </div>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {DEMO_WORKFLOWS.map((wf) => (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => setActiveDemoWf(wf.id)}
                    className="rounded-md px-2.5 py-1 font-mono-num text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: activeDemoWf === wf.id ? "var(--accent-soft-bg)" : "var(--bg-surface-2)",
                      color: activeDemoWf === wf.id ? "var(--accent)" : "var(--text-muted)",
                    }}
                  >
                    {wf.name}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {currentDemoWf.stages.map((stage) => (
                  <div key={stage.key} className="surface-raised flex items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="font-mono-num text-[12.5px] font-medium">{stage.label}</div>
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

        {/* Temporal-Inspired Interactive Recovery Walkthrough */}
        <section
          id="how-it-works"
          className="mt-20 pt-14"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="mb-8 text-center">
            <div className="font-mono-num text-[11.5px] uppercase tracking-wider" style={{ color: "var(--ok-fg)" }}>
              Failure Recovery
            </div>
            <h2 className="mt-1 text-[26px] font-semibold tracking-[-0.02em]">
              Automatic lease recovery when a worker drops
            </h2>
          </div>

          <div className="surface-panel p-6">
            <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {RECOVERY_STEPS.map((s, idx) => (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setRecoveryStep(idx)}
                  className="surface-raised p-3.5 text-left transition-all"
                  style={{
                    borderColor: recoveryStep === idx ? "var(--accent)" : "var(--border-subtle)",
                    backgroundColor: recoveryStep === idx ? "var(--accent-soft-bg)" : undefined,
                  }}
                >
                  <div className="text-[13px] font-semibold">{s.title}</div>
                  <div className="font-mono-num mt-1 text-[11px]" style={{ color: s.tone }}>
                    {s.badge}
                  </div>
                </button>
              ))}
            </div>

            <div className="surface-raised p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                  Execution Trace
                </span>
                <span
                  className="rounded px-2 py-0.5 font-mono-num text-[11px]"
                  style={{
                    color: currentRecovery.tone,
                    backgroundColor: currentRecovery.bg,
                    border: `1px solid ${currentRecovery.border}`,
                  }}
                >
                  {currentRecovery.badge}
                </span>
              </div>
              <div className="space-y-1.5 font-mono-num text-[12.5px]" style={{ color: "var(--text-secondary)" }}>
                {currentRecovery.console.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Bento Grid */}
        <section
          id="capabilities"
          className="mt-20 pt-14"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="mb-8 text-center">
            <h2 className="text-[26px] font-semibold tracking-[-0.02em]">Core Platform</h2>
            <p className="mt-1 text-[14.5px]" style={{ color: "var(--text-secondary)" }}>
              Everything needed to run, monitor, and recover distributed jobs.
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
                  <h3 className="mt-3 text-[15px] font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Problem vs Solution */}
        <section
          id="architecture"
          className="mt-20 pt-14"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="mb-8 text-center">
            <h2 className="text-[26px] font-semibold tracking-[-0.02em]">Built for real background workloads</h2>
            <p className="mt-1 text-[14.5px]" style={{ color: "var(--text-secondary)" }}>
              Move from fragile cron scripts to observable, fault-tolerant job pipelines.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="surface-panel p-6" style={{ borderColor: "var(--err-border)" }}>
              <div className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--err-fg)" }}>
                Without DOJS
              </div>
              <h3 className="mt-1 text-[16px] font-semibold">Fragile cron scripts &amp; ad-hoc queues</h3>
              <ul className="mt-3 space-y-2 text-[13.5px]" style={{ color: "var(--text-secondary)" }}>
                <li className="flex items-start gap-2">
                  <XCircle size={15} className="mt-0.5 shrink-0" style={{ color: "var(--err-fg)" }} aria-hidden="true" />
                  <span>Server crashes silently drop in-flight background jobs</span>
                </li>
                <li className="flex items-start gap-2">
                  <XCircle size={15} className="mt-0.5 shrink-0" style={{ color: "var(--err-fg)" }} aria-hidden="true" />
                  <span>Multiple workers accidentally claim and duplicate the same task</span>
                </li>
                <li className="flex items-start gap-2">
                  <XCircle size={15} className="mt-0.5 shrink-0" style={{ color: "var(--err-fg)" }} aria-hidden="true" />
                  <span>Zero visibility into which DAG step stalled or why it failed</span>
                </li>
              </ul>
            </div>

            <div className="surface-panel p-6" style={{ borderColor: "var(--ok-border)" }}>
              <div className="font-mono-num text-[11px] uppercase tracking-wider" style={{ color: "var(--ok-fg)" }}>
                With DOJS
              </div>
              <h3 className="mt-1 text-[16px] font-semibold">Durable DAG orchestration</h3>
              <ul className="mt-3 space-y-2 text-[13.5px]" style={{ color: "var(--text-secondary)" }}>
                <li className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0" style={{ color: "var(--ok-fg)" }} aria-hidden="true" />
                  <span>PostgreSQL persists every run, task attempt, lease, and log</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0" style={{ color: "var(--ok-fg)" }} aria-hidden="true" />
                  <span>FOR UPDATE SKIP LOCKED + fencing tokens prevent split-brain writes</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0" style={{ color: "var(--ok-fg)" }} aria-hidden="true" />
                  <span>Live Control Plane with React Flow DAGs, Gantt timelines, and DLQ replay</span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Bottom CTA & Footer */}
        <footer
          className="mt-20 flex flex-wrap items-center justify-between gap-4 pt-8 pb-6"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div>
            <div className="text-[16px] font-semibold">Ready to orchestrate durable workflows with DOJS?</div>
            <div className="text-[13.5px]" style={{ color: "var(--text-secondary)" }}>
              Open the Control Plane to trigger workflows, monitor workers, and replay dead-letter tasks.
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
