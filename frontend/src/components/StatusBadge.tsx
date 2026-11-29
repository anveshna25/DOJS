import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  PauseCircle,
  PowerOff,
  RotateCcw,
  SkipForward,
  XCircle,
} from "lucide-react";

type Variant = "ok" | "active" | "warn" | "err" | "neutral";

const STATUS_STYLE: Record<string, { variant: Variant; label: string }> = {
  COMPLETED: { variant: "ok", label: "Completed" },
  SUCCEEDED: { variant: "ok", label: "Succeeded" },
  ONLINE: { variant: "ok", label: "Online" },
  ACTIVE: { variant: "ok", label: "Active" },
  RELEASED: { variant: "ok", label: "Released" },
  REPLAYED: { variant: "ok", label: "Replayed" },

  RUNNING: { variant: "active", label: "Running" },
  BUSY: { variant: "active", label: "Busy" },
  READY: { variant: "active", label: "Ready" },
  QUEUED: { variant: "active", label: "Queued" },

  RETRYING: { variant: "warn", label: "Retrying" },
  DRAINING: { variant: "warn", label: "Draining" },
  PAUSED: { variant: "warn", label: "Paused" },
  SUPERSEDED: { variant: "warn", label: "Superseded" },

  FAILED: { variant: "err", label: "Failed" },
  DEAD_LETTER: { variant: "err", label: "Dead letter" },
  UNRESOLVED: { variant: "err", label: "Unresolved" },
  OFFLINE: { variant: "err", label: "Offline" },
  EXPIRED: { variant: "err", label: "Expired" },
  LEASE_EXPIRED: { variant: "err", label: "Lease expired" },
  TIMED_OUT: { variant: "err", label: "Timed out" },

  PENDING: { variant: "neutral", label: "Pending" },
  CANCELLED: { variant: "neutral", label: "Cancelled" },
  SKIPPED: { variant: "neutral", label: "Skipped" },
  DISCARDED: { variant: "neutral", label: "Discarded" },
  ARCHIVED: { variant: "neutral", label: "Archived" },
};

const VARIANT_VARS: Record<Variant, { fg: string; bg: string; border: string }> = {
  ok: { fg: "var(--ok-fg)", bg: "var(--ok-bg)", border: "var(--ok-border)" },
  active: { fg: "var(--active-fg)", bg: "var(--active-bg)", border: "var(--active-border)" },
  warn: { fg: "var(--warn-fg)", bg: "var(--warn-bg)", border: "var(--warn-border)" },
  err: { fg: "var(--err-fg)", bg: "var(--err-bg)", border: "var(--err-border)" },
  neutral: { fg: "var(--neutral-fg)", bg: "var(--neutral-bg)", border: "var(--neutral-border)" },
};

function renderGlyph(status: string) {
  switch (status) {
    case "COMPLETED":
    case "SUCCEEDED":
    case "ONLINE":
    case "ACTIVE":
    case "RELEASED":
    case "REPLAYED":
      return <CheckCircle2 size={12} aria-hidden="true" />;
    case "RUNNING":
    case "BUSY":
      return <Loader2 size={12} className="animate-spin" aria-hidden="true" />;
    case "READY":
    case "QUEUED":
      return <Layers size={12} aria-hidden="true" />;
    case "RETRYING":
      return <RotateCcw size={12} aria-hidden="true" />;
    case "DRAINING":
    case "PAUSED":
      return <PauseCircle size={12} aria-hidden="true" />;
    case "SUPERSEDED":
    case "EXPIRED":
    case "LEASE_EXPIRED":
    case "TIMED_OUT":
      return <AlertTriangle size={12} aria-hidden="true" />;
    case "OFFLINE":
      return <PowerOff size={12} aria-hidden="true" />;
    case "FAILED":
    case "DEAD_LETTER":
    case "UNRESOLVED":
      return <XCircle size={12} aria-hidden="true" />;
    case "SKIPPED":
      return <SkipForward size={12} aria-hidden="true" />;
    default:
      return <Clock size={12} aria-hidden="true" />;
  }
}

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_STYLE[status] ?? { variant: "neutral" as const, label: status };
  const palette = VARIANT_VARS[meta.variant];

  return (
    <span
      className="font-mono-num inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap"
      style={{
        color: palette.fg,
        backgroundColor: palette.bg,
        border: `1px solid ${palette.border}`,
      }}
    >
      {renderGlyph(status)}
      <span>{meta.label}</span>
    </span>
  );
}
