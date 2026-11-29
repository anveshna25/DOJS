import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { DataTable } from "../components/DataTable";
import { ModalDialog } from "../components/ModalDialog";
import { StatusBadge } from "../components/StatusBadge";
import { apiRequest } from "../lib/api";
import { formatTimestamp } from "../lib/format";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "OPERATOR" | "VIEWER";
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

interface AuditRow {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  createdAt: string;
  actorUser?: { email: string } | null;
  actorWorker?: { workerCode: string } | null;
}

export function UsersAdminPage() {
  const queryClient = useQueryClient();
  const canManage = useAuthStore((s) => s.can("users:manage"));
  const pushToast = useRealtimeStore((s) => s.pushToast);

  const [tab, setTab] = useState<"users" | "audit">("users");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"ADMIN" | "OPERATOR" | "VIEWER">("OPERATOR");
  const [err, setErr] = useState<string | null>(null);

  const { data: usersRes, isLoading: uLoading, error: uErr } = useQuery({
    queryKey: ["users"],
    queryFn: () => apiRequest<UserRow[]>("/users"),
    enabled: canManage,
  });

  const { data: auditRes, isLoading: aLoading } = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () => apiRequest<AuditRow[]>("/audit-logs?limit=100"),
    enabled: tab === "audit",
  });

  const createMut = useMutation({
    mutationFn: async (e: FormEvent) => {
      e.preventDefault();
      setErr(null);
      return apiRequest("/users", {
        method: "POST",
        body: JSON.stringify({ name, email, password, role }),
      });
    },
    onSuccess: () => {
      setOpen(false);
      setName("");
      setEmail("");
      setPassword("");
      void queryClient.invalidateQueries({ queryKey: ["users"] });
      pushToast({ tone: "success", title: "Operator account created" });
    },
    onError: (e) => setErr((e as Error).message),
  });

  const toggleActiveMut = useMutation({
    mutationFn: (u: UserRow) =>
      apiRequest(`/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !u.isActive }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["users"] }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[19px] font-semibold">Users, roles & audit log</h1>
          <p className="text-[13px]" style={{ color: "var(--text-secondary)" }}>
            Role-based access control and immutable operator action records
          </p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setOpen(true)} className="dojs-btn dojs-btn-primary">
            <Plus size={14} aria-hidden="true" />
            <span>Add user</span>
          </button>
        )}
      </div>

      <div className="flex gap-2 border-b" style={{ borderColor: "var(--border-subtle)" }}>
        <button
          type="button"
          onClick={() => setTab("users")}
          className="border-b-2 px-3 py-2 text-[13px] font-medium"
          style={{
            borderColor: tab === "users" ? "var(--accent-primary)" : "transparent",
            color: tab === "users" ? "var(--text-primary)" : "var(--text-muted)",
          }}
        >
          Accounts
        </button>
        <button
          type="button"
          onClick={() => setTab("audit")}
          className="border-b-2 px-3 py-2 text-[13px] font-medium"
          style={{
            borderColor: tab === "audit" ? "var(--accent-primary)" : "transparent",
            color: tab === "audit" ? "var(--text-primary)" : "var(--text-muted)",
          }}
        >
          Audit log
        </button>
      </div>

      {tab === "users" ? (
        !canManage ? (
          <div className="surface-panel p-5" style={{ color: "var(--text-secondary)" }}>
            Only Administrator accounts have permission (`users:manage`) to view and modify user accounts.
          </div>
        ) : (
          <DataTable
            caption="Registered users"
            loading={uLoading}
            error={uErr ? (uErr as Error).message : null}
            rows={usersRes?.data ?? []}
            rowKey={(u) => u.id}
            columns={[
              { key: "name", header: "Name", render: (u) => <span className="font-medium">{u.name}</span> },
              { key: "email", header: "Email", render: (u) => <span className="font-mono-num">{u.email}</span> },
              { key: "role", header: "Role", render: (u) => <span className="font-mono-num">{u.role}</span> },
              {
                key: "state",
                header: "State",
                render: (u) => <StatusBadge status={u.isActive ? "ACTIVE" : "PAUSED"} />,
              },
              {
                key: "login",
                header: "Last login",
                render: (u) => <span className="font-mono-num text-[12px]">{formatTimestamp(u.lastLoginAt)}</span>,
              },
              {
                key: "act",
                header: "Actions",
                align: "right",
                render: (u) => (
                  <button type="button" onClick={() => toggleActiveMut.mutate(u)} className="dojs-btn text-[12px]">
                    {u.isActive ? "Disable" : "Enable"}
                  </button>
                ),
              },
            ]}
          />
        )
      ) : (
        <DataTable
          caption="Audit log"
          loading={aLoading}
          rows={auditRes?.data ?? []}
          rowKey={(a) => a.id}
          columns={[
            { key: "time", header: "Timestamp", render: (a) => <span className="font-mono-num text-[12px]">{formatTimestamp(a.createdAt)}</span> },
            { key: "action", header: "Action", render: (a) => <span className="font-mono-num font-medium">{a.action}</span> },
            {
              key: "actor",
              header: "Actor",
              render: (a) => (
                <span className="font-mono-num text-[12px]">
                  {a.actorUser?.email ?? a.actorWorker?.workerCode ?? "system"}
                </span>
              ),
            },
            { key: "res", header: "Resource", render: (a) => <span className="font-mono-num text-[12px]">{a.resourceType}</span> },
            { key: "id", header: "Resource ID", render: (a) => <span className="font-mono-num text-[12px]">{a.resourceId ?? "--"}</span> },
          ]}
        />
      )}

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Create operator account">
        <form onSubmit={(e) => createMut.mutate(e)} className="space-y-4">
          <div>
            <label htmlFor="u-name" className="mb-1 block text-[13px] font-medium">Full name</label>
            <input id="u-name" required value={name} onChange={(e) => setName(e.target.value)} className="dojs-input w-full" />
          </div>
          <div>
            <label htmlFor="u-email" className="mb-1 block text-[13px] font-medium">Email</label>
            <input id="u-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="dojs-input w-full" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="u-pass" className="mb-1 block text-[13px] font-medium">Password (min 8 chars)</label>
              <input id="u-pass" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="dojs-input w-full" />
            </div>
            <div>
              <label htmlFor="u-role" className="mb-1 block text-[13px] font-medium">Role</label>
              <select id="u-role" value={role} onChange={(e) => setRole(e.target.value as "ADMIN" | "OPERATOR" | "VIEWER")} className="dojs-input w-full">
                <option value="ADMIN">ADMIN</option>
                <option value="OPERATOR">OPERATOR</option>
                <option value="VIEWER">VIEWER</option>
              </select>
            </div>
          </div>
          {err && <p className="text-[13px]" style={{ color: "var(--err-fg)" }}>{err}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="dojs-btn">Cancel</button>
            <button type="submit" disabled={createMut.isPending} className="dojs-btn dojs-btn-primary">Create account</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
