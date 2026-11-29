import type { DependencyCondition, TaskRunStatus } from "./enums";

export interface DagNodeRef {
  nodeKey: string;
}

export interface DagEdgeRef {
  upstreamKey: string;
  downstreamKey: string;
  condition?: DependencyCondition;
}

export interface DagValidationResult {
  valid: boolean;
  topologicalOrder: string[];
  levels: Record<string, number>;
  cycleNodes: string[];
  errors: string[];
}

export function validateDagGraph(
  nodes: readonly DagNodeRef[],
  edges: readonly DagEdgeRef[],
): DagValidationResult {
  const errors: string[] = [];
  const nodeKeys = new Set<string>();

  for (const n of nodes) {
    if (!n.nodeKey.trim()) {
      errors.push("Node key cannot be empty");
    } else if (nodeKeys.has(n.nodeKey)) {
      errors.push(`Duplicate nodeKey '${n.nodeKey}'`);
    } else {
      nodeKeys.add(n.nodeKey);
    }
  }

  if (nodeKeys.size === 0) {
    return {
      valid: false,
      topologicalOrder: [],
      levels: {},
      cycleNodes: [],
      errors: ["Workflow DAG must contain at least one task node"],
    };
  }

  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const seenEdges = new Set<string>();

  for (const key of nodeKeys) {
    adj.set(key, []);
    inDegree.set(key, 0);
  }

  for (const e of edges) {
    if (!nodeKeys.has(e.upstreamKey)) {
      errors.push(`Edge references unknown upstream node '${e.upstreamKey}'`);
      continue;
    }
    if (!nodeKeys.has(e.downstreamKey)) {
      errors.push(`Edge references unknown downstream node '${e.downstreamKey}'`);
      continue;
    }
    if (e.upstreamKey === e.downstreamKey) {
      errors.push(`Self-dependency loop on node '${e.upstreamKey}'`);
      continue;
    }
    const edgeId = `${e.upstreamKey}->${e.downstreamKey}`;
    if (seenEdges.has(edgeId)) {
      errors.push(`Duplicate dependency edge '${edgeId}'`);
      continue;
    }
    seenEdges.add(edgeId);
    adj.get(e.upstreamKey)!.push(e.downstreamKey);
    inDegree.set(e.downstreamKey, (inDegree.get(e.downstreamKey) ?? 0) + 1);
  }

  const queue: string[] = [];
  const levels: Record<string, number> = {};

  for (const [key, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(key);
      levels[key] = 0;
    }
  }

  const topologicalOrder: string[] = [];
  let cursor = 0;
  while (cursor < queue.length) {
    const curr = queue[cursor++];
    topologicalOrder.push(curr);
    const currLevel = levels[curr] ?? 0;

    for (const next of adj.get(curr) ?? []) {
      levels[next] = Math.max(levels[next] ?? 0, currLevel + 1);
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  const cycleNodes: string[] = [];
  if (topologicalOrder.length !== nodeKeys.size) {
    for (const [key, deg] of inDegree.entries()) {
      if (deg > 0) {
        cycleNodes.push(key);
      }
    }
    errors.push(`Cycle detected involving nodes: ${cycleNodes.join(", ")}`);
  }

  return {
    valid: errors.length === 0 && cycleNodes.length === 0,
    topologicalOrder,
    levels,
    cycleNodes,
    errors,
  };
}

export type UpstreamEvaluation = "READY" | "WAIT" | "SKIP";

export function evaluateDownstreamReadiness(
  dependencies: ReadonlyArray<{ upstreamStatus: TaskRunStatus; condition: DependencyCondition }>,
): UpstreamEvaluation {
  if (dependencies.length === 0) {
    return "READY";
  }

  let anyWaiting = false;
  for (const dep of dependencies) {
    const s = dep.upstreamStatus;
    const isTerminal =
      s === "SUCCEEDED" ||
      s === "FAILED" ||
      s === "DEAD_LETTER" ||
      s === "CANCELLED" ||
      s === "SKIPPED";

    if (!isTerminal) {
      anyWaiting = true;
      continue;
    }

    if (dep.condition === "ON_SUCCESS") {
      if (s !== "SUCCEEDED") {
        return "SKIP";
      }
    } else if (dep.condition === "ON_FAILURE") {
      if (s !== "FAILED" && s !== "DEAD_LETTER") {
        return "SKIP";
      }
    }
  }

  return anyWaiting ? "WAIT" : "READY";
}
