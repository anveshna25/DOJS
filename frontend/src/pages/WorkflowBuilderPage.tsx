import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  addEdge,
  Background,
  Controls,
  MarkerType,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import { HANDLER_CATALOG, QUEUE_NAMES, validateDagGraph } from "@dojs/shared";
import { AlertTriangle, CheckCircle2, Play, Plus, Save, Trash2 } from "lucide-react";
import { apiRequest } from "../lib/api";
import { useRealtimeStore } from "../store/realtimeStore";

interface BuilderNodeData extends Record<string, unknown> {
  nodeKey: string;
  label: string;
  handler: string;
  queueName: string;
  priority: number;
  timeoutMs: number;
  leaseDurationMs: number;
  maxAttempts: number;
  configPayloadText: string;
}

export function WorkflowBuilderPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === "new";
  const navigate = useNavigate();
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [name, setName] = useState(isNew ? "Custom Processing Pipeline" : "");
  const [description, setDescription] = useState("");
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<BuilderNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { data: existingWf } = useQuery({
    queryKey: ["workflow-edit", id],
    queryFn: () =>
      apiRequest<{
        id: string;
        name: string;
        description: string | null;
        versions: Array<{
          nodes: Array<{
            id: string;
            nodeKey: string;
            label: string;
            handler: string;
            queueName: string;
            priority: number;
            timeoutMs: number;
            leaseDurationMs: number;
            configPayloadJson: Record<string, unknown>;
            retryPolicyJson: { maxAttempts?: number };
            positionX: number;
            positionY: number;
          }>;
          dependencies: Array<{
            id: string;
            upstreamNodeId: string;
            downstreamNodeId: string;
            condition: string;
          }>;
        }>;
      }>(`/workflows/${id}`),
    enabled: !isNew,
  });

  useEffect(() => {
    if (!existingWf?.data) return;
    setName(existingWf.data.name);
    setDescription(existingWf.data.description ?? "");
    const ver = existingWf.data.versions[0];
    if (!ver) return;

    const loadedNodes: Node<BuilderNodeData>[] = ver.nodes.map((n) => ({
      id: n.id,
      position: { x: n.positionX, y: n.positionY },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        nodeKey: n.nodeKey,
        label: n.label,
        handler: n.handler,
        queueName: n.queueName,
        priority: n.priority,
        timeoutMs: n.timeoutMs,
        leaseDurationMs: n.leaseDurationMs,
        maxAttempts: n.retryPolicyJson?.maxAttempts ?? 3,
        configPayloadText: JSON.stringify(n.configPayloadJson ?? {}, null, 2),
      },
      style: {
        background: "#181C22",
        color: "#E6E9EE",
        border: "1px solid #3D4452",
        borderRadius: 6,
        padding: 10,
        fontFamily: "IBM Plex Sans, sans-serif",
        fontSize: 12.5,
      },
    }));

    const loadedEdges: Edge[] = ver.dependencies.map((d) => ({
      id: d.id,
      source: d.upstreamNodeId,
      target: d.downstreamNodeId,
      label: d.condition,
      data: { condition: d.condition },
      markerEnd: { type: MarkerType.ArrowClosed },
      style: { stroke: "#5A6270", strokeWidth: 1.5 },
    }));

    setNodes(loadedNodes);
    setEdges(loadedEdges);
  }, [existingWf, setNodes, setEdges]);

  const dagValidation = useMemo(() => {
    const idToKey = new Map(nodes.map((n) => [n.id, n.data.nodeKey]));
    return validateDagGraph(
      nodes.map((n) => ({ nodeKey: n.data.nodeKey })),
      edges
        .filter((e) => idToKey.has(e.source) && idToKey.has(e.target))
        .map((e) => ({
          upstreamKey: idToKey.get(e.source)!,
          downstreamKey: idToKey.get(e.target)!,
        })),
    );
  }, [nodes, edges]);

  const addHandlerNode = (handlerKey: string) => {
    const spec = HANDLER_CATALOG.find((h) => h.key === handlerKey) ?? HANDLER_CATALOG[0];
    const index = nodes.length + 1;
    const nodeKey = `${spec.key}_${index}`;
    const newId = `node_${Date.now()}_${index}`;
    const newNode: Node<BuilderNodeData> = {
      id: newId,
      position: { x: 80 + (nodes.length % 4) * 240, y: 80 + Math.floor(nodes.length / 4) * 140 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        nodeKey,
        label: `${spec.label} ${index}`,
        handler: spec.key,
        queueName: spec.defaultQueue,
        priority: 60,
        timeoutMs: spec.defaultTimeoutMs,
        leaseDurationMs: spec.defaultLeaseMs,
        maxAttempts: 3,
        configPayloadText: "{}",
      },
      style: {
        background: "#181C22",
        color: "#E6E9EE",
        border: "1px solid #3D4452",
        borderRadius: 6,
        padding: 10,
        fontFamily: "IBM Plex Sans, sans-serif",
        fontSize: 12.5,
      },
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(newId);
    setSelectedEdgeId(null);
  };

  const onConnect = (connection: Connection) => {
    setEdges((eds) =>
      addEdge(
        {
          ...connection,
          label: "ON_SUCCESS",
          data: { condition: "ON_SUCCESS" },
          markerEnd: { type: MarkerType.ArrowClosed },
          style: { stroke: "#5A6270", strokeWidth: 1.5 },
        },
        eds,
      ),
    );
  };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );
  const selectedEdge = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) ?? null,
    [edges, selectedEdgeId],
  );

  const updateSelectedNode = (patch: Partial<BuilderNodeData>) => {
    if (!selectedNode) return;
    setNodes((prev) =>
      prev.map((n) =>
        n.id === selectedNode.id
          ? { ...n, data: { ...n.data, ...patch } }
          : n,
      ),
    );
  };

  const buildPayload = () => {
    const idToKey = new Map(nodes.map((n) => [n.id, n.data.nodeKey]));
    return {
      name: name.trim() || "Untitled Workflow",
      description: description.trim() || undefined,
      nodes: nodes.map((n) => ({
        nodeKey: n.data.nodeKey,
        label: n.data.label,
        handler: n.data.handler,
        queueName: n.data.queueName,
        priority: n.data.priority,
        timeoutMs: n.data.timeoutMs,
        leaseDurationMs: n.data.leaseDurationMs,
        retryPolicy: { maxAttempts: n.data.maxAttempts, backoffType: "EXPONENTIAL", baseDelayMs: 2000, maxDelayMs: 60000 },
        configPayload: JSON.parse(n.data.configPayloadText || "{}"),
        positionX: Math.round(n.position.x),
        positionY: Math.round(n.position.y),
      })),
      edges: edges.map((e) => ({
        upstreamKey: idToKey.get(e.source)!,
        downstreamKey: idToKey.get(e.target)!,
        condition: (e.data as { condition?: string })?.condition ?? "ON_SUCCESS",
      })),
    };
  };

  const saveMutation = useMutation({
    mutationFn: async (runAfterSave: boolean) => {
      setSaveError(null);
      const body = buildPayload();
      const saved = isNew
        ? await apiRequest<{ id: string }>("/workflows", { method: "POST", body: JSON.stringify(body) })
        : await apiRequest<{ id: string }>(`/workflows/${id}`, { method: "PATCH", body: JSON.stringify(body) });

      if (runAfterSave) {
        const exec = await apiRequest<{ id: string; executionCode: string }>(`/workflows/${saved.data.id}/trigger`, {
          method: "POST",
          body: JSON.stringify({ inputPayload: {} }),
        });
        return { workflowId: saved.data.id, executionId: exec.data.id, executionCode: exec.data.executionCode };
      }
      return { workflowId: saved.data.id };
    },
    onSuccess: (res) => {
      pushToast({
        tone: "success",
        title: res.executionCode ? `Saved & triggered ${res.executionCode}` : "Workflow version saved",
      });
      if (res.executionId) navigate(`/executions/${res.executionId}`);
      else navigate(`/workflows/${res.workflowId}`);
    },
    onError: (err) => setSaveError((err as Error).message),
  });

  return (
    <div className="space-y-4">
      <div className="surface-panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <input
            aria-label="Workflow name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workflow name"
            className="dojs-input min-w-[240px] font-medium"
          />
          <input
            aria-label="Workflow description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional operational description"
            className="dojs-input min-w-[260px] flex-1"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!dagValidation.valid || saveMutation.isPending}
            onClick={() => saveMutation.mutate(false)}
            className="dojs-btn"
          >
            <Save size={14} aria-hidden="true" />
            <span>{isNew ? "Create workflow" : "Save version"}</span>
          </button>
          <button
            type="button"
            disabled={!dagValidation.valid || saveMutation.isPending}
            onClick={() => saveMutation.mutate(true)}
            className="dojs-btn dojs-btn-primary"
          >
            <Play size={14} aria-hidden="true" />
            <span>Save and trigger</span>
          </button>
        </div>
      </div>

      {/* DAG Live Validation Status */}
      <div
        role="status"
        className="flex items-center justify-between rounded px-3.5 py-2 text-[12.5px]"
        style={{
          backgroundColor: dagValidation.valid ? "var(--ok-bg)" : "var(--err-bg)",
          border: `1px solid ${dagValidation.valid ? "var(--ok-border)" : "var(--err-border)"}`,
          color: dagValidation.valid ? "var(--ok-fg)" : "var(--err-fg)",
        }}
      >
        <div className="flex items-center gap-2">
          {dagValidation.valid ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
          <span>
            {dagValidation.valid
              ? `Valid DAG (${nodes.length} nodes, topological order: ${dagValidation.topologicalOrder.join(" -> ")})`
              : dagValidation.errors.join("; ")}
          </span>
        </div>
        {saveError && <span>Save failed: {saveError}</span>}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left Handler Catalog Palette */}
        <aside className="surface-panel p-3 xl:col-span-2">
          <h2 className="mb-2 text-[13px] font-semibold">Task handlers</h2>
          <p className="mb-3 text-[12px]" style={{ color: "var(--text-muted)" }}>
            Click a handler to append a DAG node
          </p>
          <div className="space-y-1.5">
            {HANDLER_CATALOG.map((h) => (
              <button
                key={h.key}
                type="button"
                onClick={() => addHandlerNode(h.key)}
                className="dojs-btn w-full justify-between text-left text-[12px]"
              >
                <span className="truncate">{h.label}</span>
                <Plus size={12} aria-hidden="true" />
              </button>
            ))}
          </div>
        </aside>

        {/* Center React Flow Canvas */}
        <div
          className="surface-panel overflow-hidden xl:col-span-7"
          style={{ height: 540 }}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_e, node) => {
              setSelectedNodeId(node.id);
              setSelectedEdgeId(null);
            }}
            onEdgeClick={(_e, edge) => {
              setSelectedEdgeId(edge.id);
              setSelectedNodeId(null);
            }}
            fitView
          >
            <Background color="#242933" gap={20} size={1} />
            <Controls />
          </ReactFlow>
        </div>

        {/* Right Node / Edge Property Inspector */}
        <aside className="surface-panel p-4 xl:col-span-3">
          {selectedNode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold">Node settings</h2>
                <button
                  type="button"
                  onClick={() => {
                    setNodes((p) => p.filter((n) => n.id !== selectedNode.id));
                    setEdges((p) => p.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
                    setSelectedNodeId(null);
                  }}
                  aria-label="Delete selected node"
                  className="dojs-btn dojs-btn-danger"
                >
                  <Trash2 size={13} />
                </button>
              </div>

              <div>
                <label className="mb-1 block text-[12px]">Node key</label>
                <input
                  value={selectedNode.data.nodeKey}
                  onChange={(e) => updateSelectedNode({ nodeKey: e.target.value })}
                  className="dojs-input font-mono-num w-full text-[12.5px]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[12px]">Display label</label>
                <input
                  value={selectedNode.data.label}
                  onChange={(e) => updateSelectedNode({ label: e.target.value })}
                  className="dojs-input w-full text-[12.5px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[12px]">Handler</label>
                  <select
                    value={selectedNode.data.handler}
                    onChange={(e) => updateSelectedNode({ handler: e.target.value })}
                    className="dojs-input w-full text-[12px]"
                  >
                    {HANDLER_CATALOG.map((h) => (
                      <option key={h.key} value={h.key}>
                        {h.key}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px]">Queue</label>
                  <select
                    value={selectedNode.data.queueName}
                    onChange={(e) => updateSelectedNode({ queueName: e.target.value })}
                    className="dojs-input w-full text-[12px]"
                  >
                    {QUEUE_NAMES.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[12px]">Retries</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={selectedNode.data.maxAttempts}
                    onChange={(e) => updateSelectedNode({ maxAttempts: Number(e.target.value) })}
                    className="dojs-input font-mono-num w-full text-[12px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px]">Timeout ms</label>
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={selectedNode.data.timeoutMs}
                    onChange={(e) => updateSelectedNode({ timeoutMs: Number(e.target.value) })}
                    className="dojs-input font-mono-num w-full text-[12px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px]">Lease ms</label>
                  <input
                    type="number"
                    min={2000}
                    step={1000}
                    value={selectedNode.data.leaseDurationMs}
                    onChange={(e) => updateSelectedNode({ leaseDurationMs: Number(e.target.value) })}
                    className="dojs-input font-mono-num w-full text-[12px]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px]">Config payload JSON</label>
                <textarea
                  rows={4}
                  value={selectedNode.data.configPayloadText}
                  onChange={(e) => updateSelectedNode({ configPayloadText: e.target.value })}
                  className="dojs-input font-mono-num w-full text-[12px]"
                />
              </div>
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-semibold">Dependency edge</h2>
                <button
                  type="button"
                  onClick={() => {
                    setEdges((p) => p.filter((e) => e.id !== selectedEdge.id));
                    setSelectedEdgeId(null);
                  }}
                  aria-label="Delete selected edge"
                  className="dojs-btn dojs-btn-danger"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div>
                <label className="mb-1 block text-[12px]">Condition</label>
                <select
                  value={(selectedEdge.data as { condition?: string })?.condition ?? "ON_SUCCESS"}
                  onChange={(e) => {
                    const nextCond = e.target.value;
                    setEdges((prev) =>
                      prev.map((edge) =>
                        edge.id === selectedEdge.id
                          ? { ...edge, label: nextCond, data: { condition: nextCond } }
                          : edge,
                      ),
                    );
                  }}
                  className="dojs-input w-full"
                >
                  <option value="ON_SUCCESS">ON_SUCCESS</option>
                  <option value="ON_FAILURE">ON_FAILURE</option>
                  <option value="ON_ALWAYS">ON_ALWAYS</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-[13px]" style={{ color: "var(--text-secondary)" }}>
              <h2 className="text-[14px] font-semibold" style={{ color: "var(--text-primary)" }}>
                Inspector
              </h2>
              <p>Select any node or edge on the canvas to configure handlers, retry limits, timeouts, or dependency conditions.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
