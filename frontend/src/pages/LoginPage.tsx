import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { apiRequest, ApiClientError } from "../lib/api";
import { useAuthStore, type AuthUser } from "../store/authStore";

const DEMO_ACCOUNTS = [
  { label: "Admin", email: "admin@dojs.local", pass: "DojsAdmin!2026" },
  { label: "Operator", email: "operator@dojs.local", pass: "DojsOperator!2026" },
  { label: "Viewer", email: "viewer@dojs.local", pass: "DojsViewer!2026" },
];

export function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  const [email, setEmail] = useState("admin@dojs.local");
  const [password, setPassword] = useState("DojsAdmin!2026");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        accessToken: string;
        refreshToken: string;
        user: AuthUser;
      }>("/auth/login", {
        method: "POST",
        skipAuth: true,
        body: JSON.stringify({ email, password }),
      });
      setSession(res.data);
      navigate("/console");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center p-4"
      style={{ backgroundColor: "var(--bg-canvas)" }}
    >
      <div className="surface-panel w-full max-w-md p-6">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 items-center justify-center rounded"
            style={{ backgroundColor: "var(--accent-soft-bg)", border: "1px solid var(--accent-soft-border)" }}
          >
            <Lock size={15} style={{ color: "var(--active-fg)" }} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-[17px] font-semibold">DOJS Control Plane</h1>
            <p className="text-[12.5px]" style={{ color: "var(--text-secondary)" }}>
              Sign in to manage workflows, jobs, and workers
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="login-email" className="mb-1 block text-[13px] font-medium">
              Email address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="dojs-input w-full"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="mb-1 block text-[13px] font-medium">
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="dojs-input w-full"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded px-3 py-2 text-[13px]"
              style={{
                backgroundColor: "var(--err-bg)",
                border: "1px solid var(--err-border)",
                color: "var(--err-fg)",
              }}
            >
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="dojs-btn dojs-btn-primary w-full">
            {submitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div
          className="mt-5 pt-4"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
            Seeded evaluation accounts
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword(acc.pass);
                }}
                className="dojs-btn text-[12px]"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
