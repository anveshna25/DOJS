import { create } from "zustand";
import { io, type Socket } from "socket.io-client";
import type { QueryClient } from "@tanstack/react-query";

const WS_URL = import.meta.env.VITE_WS_URL ?? "http://localhost:4000";

export interface ToastNotice {
  id: string;
  tone: "info" | "success" | "warn" | "error";
  title: string;
  detail?: string;
}

interface RealtimeState {
  connected: boolean;
  lastEventAt: string | null;
  liveLogs: Array<{
    id: string;
    executionId: string | null;
    taskRunId: string | null;
    workerId: string | null;
    level: string;
    eventType: string;
    message: string;
    timestamp: string;
  }>;
  toasts: ToastNotice[];
  setConnected: (connected: boolean) => void;
  pushLiveLog: (log: RealtimeState["liveLogs"][number]) => void;
  pushToast: (toast: Omit<ToastNotice, "id">) => void;
  dismissToast: (id: string) => void;
}

export const useRealtimeStore = create<RealtimeState>((set) => ({
  connected: false,
  lastEventAt: null,
  liveLogs: [],
  toasts: [],
  setConnected: (connected) => set({ connected }),
  pushLiveLog: (log) =>
    set((s) => ({
      lastEventAt: log.timestamp,
      liveLogs: [log, ...s.liveLogs].slice(0, 250),
    })),
  pushToast: (toast) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }].slice(-4) }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

let socketInstance: Socket | null = null;

export function connectRealtimeSocket(queryClient: QueryClient): () => void {
  if (!socketInstance) {
    socketInstance = io(WS_URL, {
      transports: ["websocket", "polling"],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
  }

  const store = useRealtimeStore.getState();

  const onConnect = () => store.setConnected(true);
  const onDisconnect = () => store.setConnected(false);

  const invalidate = (keys: string[][]) => {
    for (const key of keys) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };

  const onExecution = (payload: { executionId: string }) => {
    useRealtimeStore.setState({ lastEventAt: new Date().toISOString() });
    invalidate([["executions"], ["execution", payload.executionId], ["analytics"]]);
  };

  const onTask = (payload: { executionId: string; taskRunId: string }) => {
    useRealtimeStore.setState({ lastEventAt: new Date().toISOString() });
    invalidate([
      ["executions"],
      ["execution", payload.executionId],
      ["tasks"],
      ["task", payload.taskRunId],
      ["analytics"],
    ]);
  };

  const onWorker = () => {
    useRealtimeStore.setState({ lastEventAt: new Date().toISOString() });
    invalidate([["workers"], ["analytics"]]);
  };

  const onLease = (payload: { executionId: string; action: string }) => {
    useRealtimeStore.setState({ lastEventAt: new Date().toISOString() });
    invalidate([["workers"], ["leases"], ["execution", payload.executionId]]);
    if (payload.action === "EXPIRED" || payload.action === "STALE_REJECTED") {
      store.pushToast({
        tone: "warn",
        title: payload.action === "EXPIRED" ? "Lease expired" : "Stale lease rejected",
        detail: `Fencing recovery activated on execution`,
      });
    }
  };

  const onDlq = () => {
    useRealtimeStore.setState({ lastEventAt: new Date().toISOString() });
    invalidate([["dlq"], ["analytics"], ["executions"]]);
  };

  const onLog = (payload: RealtimeState["liveLogs"][number]) => {
    store.pushLiveLog(payload);
    invalidate([["logs"]]);
  };

  socketInstance.on("connect", onConnect);
  socketInstance.on("disconnect", onDisconnect);
  socketInstance.on("execution:updated", onExecution);
  socketInstance.on("task:updated", onTask);
  socketInstance.on("worker:heartbeat", onWorker);
  socketInstance.on("worker:status", onWorker);
  socketInstance.on("lease:event", onLease);
  socketInstance.on("dlq:updated", onDlq);
  socketInstance.on("log:appended", onLog);

  if (socketInstance.connected) store.setConnected(true);

  return () => {
    socketInstance?.off("connect", onConnect);
    socketInstance?.off("disconnect", onDisconnect);
    socketInstance?.off("execution:updated", onExecution);
    socketInstance?.off("task:updated", onTask);
    socketInstance?.off("worker:heartbeat", onWorker);
    socketInstance?.off("worker:status", onWorker);
    socketInstance?.off("lease:event", onLease);
    socketInstance?.off("dlq:updated", onDlq);
    socketInstance?.off("log:appended", onLog);
  };
}
