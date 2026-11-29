import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { StatusBadge } from "./StatusBadge";

interface DagNodeData extends Record<string, unknown> {
  label: string;
  nodeKey: string;
  handler: string;
  status?: string;
  workerCode?: string | null;
  attemptCount?: number;
  selected?: boolean;
}

function TelemetryDagNode({ data }: NodeProps<Node<DagNodeData>>) {
  const statusBorder =
    data.status === "SUCCEEDED"
      ? "var(--ok-border)"
      : data.status === "RUNNING"
        ? "var(--active-border)"
        : data.status === "RETRYING"
          ? "var(--warn-border)"
          : data.status === "FAILED" || data.status === "DEAD_LETTER"
            ? "var(--err-border)"
            : "var(--border-strong)";

  return (
    <div
      className="min-w-[205px] rounded-md px-3 py-2.5 text-left"
      style={{
        backgroundColor: data.selected ? "var(--bg-surface-3)" : "var(--bg-surface-2)",
        border: `1.5px solid ${data.selected ? "var(--accent-primary)" : statusBorder}`,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: "var(--border-strong)", width: 8, height: 8 }}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-num text-[12px] font-medium" style={{ color: "var(--text-primary)" }}>
          {data.nodeKey}
        </span>
        {data.status && <StatusBadge status={data.status} />}
      </div>
      <div className="mt-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
        {data.label}
      </div>
      <div className="font-mono-num mt-1.5 flex items-center justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
        <span>{data.handler}</span>
        {data.workerCode ? <span>{data.workerCode}</span> : data.attemptCount ? <span>att {data.attemptCount}</span> : null}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        style={{ background: "var(--border-strong)", width: 8, height: 8 }}
      />
    </div>
  );
}

const nodeTypes = { telemetryNode: TelemetryDagNode };

export interface DagGraphNodeInput {
  id: string;
  nodeKey: string;
  label: string;
  handler: string;
  positionX: number;
  positionY: number;
  status?: string;
  workerCode?: string | null;
  attemptCount?: number;
}

export interface DagGraphEdgeInput {
  id: string;
  upstreamNodeId: string;
  downstreamNodeId: string;
  condition: string;
}

export function DagViewer({
  nodes,
  edges,
  selectedNodeKey,
  onSelectNodeKey,
  height = 340,
}: {
  nodes: DagGraphNodeInput[];
  edges: DagGraphEdgeInput[];
  selectedNodeKey?: string | null;
  onSelectNodeKey?: (nodeKey: string) => void;
  height?: number;
}) {
  const rfNodes = useMemo<Node<DagNodeData>[]>(
    () =>
      nodes.map((n, idx) => ({
        id: n.id,
        type: "telemetryNode",
        position: {
          x: n.positionX || idx * 250,
          y: n.positionY || 120,
        },
        data: {
          label: n.label,
          nodeKey: n.nodeKey,
          handler: n.handler,
          status: n.status,
          workerCode: n.workerCode,
          attemptCount: n.attemptCount,
          selected: selectedNodeKey === n.nodeKey,
        },
      })),
    [nodes, selectedNodeKey],
  );

  const rfEdges = useMemo<Edge[]>(
    () =>
      edges.map((e) => ({
        id: e.id,
        source: e.upstreamNodeId,
        target: e.downstreamNodeId,
        label: e.condition !== "ON_SUCCESS" ? e.condition : undefined,
        animated: nodes.some((n) => n.id === e.upstreamNodeId && n.status === "RUNNING"),
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: "#6A7280" },
        style: { stroke: "#5A6270", strokeWidth: 1.5 },
      })),
    [edges, nodes],
  );

  return (
    <div style={{ width: "100%", height }} className="overflow-hidden rounded-md border border-[var(--border-subtle)]">
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        nodesDraggable={false}
        nodesConnectable={false}
        onNodeClick={(_e, node) => {
          const nk = (node.data as DagNodeData).nodeKey;
          if (onSelectNodeKey) onSelectNodeKey(nk);
        }}
      >
        <Background color="#242933" gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
