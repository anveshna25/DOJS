import type {
  DlqStatus,
  LeaseStatus,
  LogLevel,
  TaskRunStatus,
  WorkerStatus,
  WorkflowExecutionStatus,
} from "./enums";

export const REDIS_EVENTS_CHANNEL = "dojs:events";

export type DojsRealtimeEvent =
  | {
      type: "execution:updated";
      payload: {
        executionId: string;
        executionCode: string;
        status: WorkflowExecutionStatus;
        durationMs: number | null;
        updatedAt: string;
      };
    }
  | {
      type: "task:updated";
      payload: {
        executionId: string;
        taskRunId: string;
        taskKey: string;
        status: TaskRunStatus;
        attemptCount: number;
        fencingToken: number;
        workerId: string | null;
        updatedAt: string;
      };
    }
  | {
      type: "worker:heartbeat";
      payload: {
        workerId: string;
        workerCode: string;
        status: WorkerStatus;
        activeTaskCount: number;
        cpuLoadPercent: number;
        memoryUsageMb: number;
        recordedAt: string;
      };
    }
  | {
      type: "worker:status";
      payload: {
        workerId: string;
        workerCode: string;
        status: WorkerStatus;
        reason?: string;
        updatedAt: string;
      };
    }
  | {
      type: "lease:event";
      payload: {
        action: LeaseStatus | "STALE_REJECTED";
        taskRunId: string;
        taskKey: string;
        executionId: string;
        workerId: string;
        fencingToken: number;
        expiresAt?: string;
        timestamp: string;
      };
    }
  | {
      type: "log:appended";
      payload: {
        id: string;
        executionId: string | null;
        taskRunId: string | null;
        workerId: string | null;
        attemptNumber: number | null;
        level: LogLevel;
        eventType: string;
        message: string;
        timestamp: string;
      };
    }
  | {
      type: "dlq:updated";
      payload: {
        dlqId: string;
        taskRunId: string;
        executionId: string;
        status: DlqStatus;
        timestamp: string;
      };
    };
