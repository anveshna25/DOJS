import { describe, expect, it } from "vitest";
import { deriveExecutionStatus } from "./readinessEngine";
import { computeBackoffDelayMs } from "../recovery/watchdog";

describe("Scheduler state derivations", () => {
  it("keeps execution RUNNING while ready, queued, running, or pending tasks exist", () => {
    expect(deriveExecutionStatus("RUNNING", ["SUCCEEDED", "READY", "PENDING"])).toBe("RUNNING");
    expect(deriveExecutionStatus("RUNNING", ["SUCCEEDED", "RUNNING"])).toBe("RUNNING");
  });

  it("reports RETRYING when no tasks are active and at least one awaits retry", () => {
    expect(deriveExecutionStatus("RUNNING", ["SUCCEEDED", "RETRYING", "PENDING"])).toBe("RETRYING");
  });

  it("settles execution to COMPLETED, FAILED, or DEAD_LETTER once terminal", () => {
    expect(deriveExecutionStatus("RUNNING", ["SUCCEEDED", "SUCCEEDED", "SKIPPED"])).toBe("COMPLETED");
    expect(deriveExecutionStatus("RUNNING", ["SUCCEEDED", "DEAD_LETTER", "SKIPPED"])).toBe("DEAD_LETTER");
    expect(deriveExecutionStatus("RUNNING", ["SUCCEEDED", "FAILED"])).toBe("FAILED");
    expect(deriveExecutionStatus("CANCELLED", ["SUCCEEDED"])).toBe("CANCELLED");
  });

  it("computes exponential and capped retry backoff delays", () => {
    const policy = { backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 10000 };
    expect(computeBackoffDelayMs(policy, 1)).toBe(2000);
    expect(computeBackoffDelayMs(policy, 2)).toBe(4000);
    expect(computeBackoffDelayMs(policy, 3)).toBe(8000);
    expect(computeBackoffDelayMs(policy, 4)).toBe(10000);
  });
});
