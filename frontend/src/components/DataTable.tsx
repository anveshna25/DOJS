import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

export interface ColumnDef<T> {
  key: string;
  header: string;
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
  align?: "left" | "right";
  className?: string;
}

interface DataTableProps<T> {
  caption: string;
  rows: T[];
  columns: ColumnDef<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
  loading?: boolean;
  error?: string | null;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function DataTable<T>({
  caption,
  rows,
  columns,
  rowKey,
  onRowClick,
  selectedKey,
  loading,
  error,
  emptyTitle = "No records found",
  emptyDescription = "Adjust filters or create a new entry to populate this view.",
  emptyAction,
}: DataTableProps<T>) {
  const [sortState, setSortState] = useState<{ key: string; dir: "ascending" | "descending" } | null>(
    null,
  );

  const sortedRows = useMemo(() => {
    if (!sortState) return rows;
    const col = columns.find((c) => c.key === sortState.key);
    if (!col?.sortValue) return rows;
    const factor = sortState.dir === "ascending" ? 1 : -1;
    const copy = [...rows];
    copy.sort((a, b) => {
      const va = col.sortValue!(a);
      const vb = col.sortValue!(b);
      if (typeof va === "number" && typeof vb === "number") {
        return factor * (va - vb);
      }
      return factor * collator.compare(String(va), String(vb));
    });
    return copy;
  }, [rows, columns, sortState]);

  const toggleSort = (key: string) => {
    setSortState((prev) => {
      if (prev?.key === key) {
        return { key, dir: prev.dir === "ascending" ? "descending" : "ascending" };
      }
      return { key, dir: "ascending" };
    });
  };

  if (loading) {
    return (
      <div className="surface-panel p-4" aria-busy="true">
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-9 animate-pulse rounded"
              style={{ backgroundColor: "var(--bg-surface-2)" }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="surface-panel p-5"
        style={{ borderColor: "var(--err-border)", backgroundColor: "var(--err-bg)" }}
      >
        <p className="font-medium" style={{ color: "var(--err-fg)" }}>
          Failed to load table data
        </p>
        <p className="mt-1 text-[13px]" style={{ color: "var(--text-secondary)" }}>
          {error}
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="surface-panel flex flex-col items-start gap-2 p-6">
        <h3 className="text-[14px] font-semibold">{emptyTitle}</h3>
        <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
          {emptyDescription}
        </p>
        {emptyAction && <div className="mt-2">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <div
      className="surface-panel table-scroll-region"
      tabIndex={0}
      role="region"
      aria-label={caption}
    >
      <table className="dojs-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((col) => {
              const activeDir = sortState?.key === col.key ? sortState.dir : undefined;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={activeDir}
                  style={{ textAlign: col.align ?? "left" }}
                >
                  {col.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={col.align === "right" ? "justify-end" : ""}
                    >
                      <span>{col.header}</span>
                      {activeDir === "ascending" ? (
                        <ArrowUp size={12} aria-hidden="true" />
                      ) : activeDir === "descending" ? (
                        <ArrowDown size={12} aria-hidden="true" />
                      ) : (
                        <ArrowUpDown size={12} className="opacity-45" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sortedRows.map((row) => {
            const key = rowKey(row);
            const selected = selectedKey === key;
            return (
              <tr
                key={key}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={onRowClick ? "cursor-pointer" : ""}
                style={selected ? { backgroundColor: "var(--bg-surface-3)" } : undefined}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={col.className}
                    style={{ textAlign: col.align ?? "left" }}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
