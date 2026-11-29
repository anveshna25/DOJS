import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DataTable } from "../components/DataTable";
import { apiRequest } from "../lib/api";
import { formatDuration } from "../lib/format";

interface TimeseriesPayload {
  hourly: Array<{ hour: string; completed: number; retried: number; failed: number }>;
  latencyByHandler: Array<{ handler: string; count: number; avgMs: number; p95Ms: number }>;
  failureClasses: Array<{ name: string; count: number }>;
}

export function AnalyticsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["analytics", "timeseries"],
    queryFn: () => apiRequest<TimeseriesPayload>("/analytics/timeseries"),
  });

  const ts = data?.data;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[19px] font-semibold">Operational analytics</h1>
        <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
          Aggregated task throughput, handler execution latency distributions, and retry classifications
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="surface-panel p-4">
          <h2 className="mb-3 text-[14px] font-semibold">24h task attempt outcomes</h2>
          <div style={{ width: "100%", height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={ts?.hourly ?? []}>
                <CartesianGrid stroke="var(--border-subtle)" vertical={false} />
                <XAxis dataKey="hour" tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }} minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                <Tooltip contentStyle={{ backgroundColor: "var(--bg-surface-2)", border: "1px solid var(--border-strong)", fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="completed" fill="#3EC98A" name="Completed" />
                <Bar isAnimationActive={false} dataKey="retried" fill="#E0AD4A" name="Retried" />
                <Bar isAnimationActive={false} dataKey="failed" fill="#ED6A62" name="Failed" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="surface-panel p-4">
          <h2 className="mb-3 text-[14px] font-semibold">Handler duration benchmarks (ms)</h2>
          <div style={{ width: "100%", height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={ts?.latencyByHandler ?? []} layout="vertical" margin={{ left: 30 }}>
                <CartesianGrid stroke="var(--border-subtle)" horizontal={false} />
                <XAxis type="number" tick={{ fill: "#8F98A6", fontSize: 11, fontFamily: "IBM Plex Mono" }} />
                <YAxis
                  dataKey="handler"
                  type="category"
                  width={120}
                  tick={{ fill: "#E6E9EE", fontSize: 11.5, fontFamily: "IBM Plex Mono" }}
                />
                <Tooltip contentStyle={{ backgroundColor: "var(--bg-surface-2)", border: "1px solid var(--border-strong)", fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="avgMs" fill="#64A8FF" name="Avg ms" />
                <Bar isAnimationActive={false} dataKey="p95Ms" fill="#E0AD4A" name="P95 ms" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="space-y-2">
        <h2 className="text-[14px] font-semibold">Handler latency table</h2>
        <DataTable
          caption="Handler latency summary"
          loading={isLoading}
          rows={ts?.latencyByHandler ?? []}
          rowKey={(r) => r.handler}
          emptyTitle="No settled task durations yet"
          emptyDescription="Execute jobs or workflows so workers record settled task timing percentiles."
          columns={[
            { key: "handler", header: "Handler", render: (r) => <span className="font-mono-num">{r.handler}</span> },
            { key: "count", header: "Runs", align: "right", render: (r) => <span className="font-mono-num">{r.count}</span> },
            { key: "avg", header: "Average", align: "right", render: (r) => <span className="font-mono-num">{formatDuration(r.avgMs)}</span> },
            { key: "p95", header: "P95", align: "right", render: (r) => <span className="font-mono-num">{formatDuration(r.p95Ms)}</span> },
          ]}
        />
      </section>
    </div>
  );
}
