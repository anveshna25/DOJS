import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Briefcase,
  CalendarClock,
  Cpu,
  GitBranch,
  Inbox,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  PlaySquare,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { useRealtimeStore } from "../store/realtimeStore";
import { useTheme } from "../store/themeStore";
import { CommandPalette } from "./CommandPalette";

const NAV_GROUPS = [
  {
    title: "Orchestrate",
    items: [
      { to: "/console", label: "Control Plane", icon: LayoutDashboard, end: true },
      { to: "/executions", label: "Executions", icon: PlaySquare },
      { to: "/workflows", label: "Workflows", icon: GitBranch },
      { to: "/jobs", label: "Jobs", icon: Briefcase },
      { to: "/tasks", label: "Tasks", icon: ListChecks },
      { to: "/schedules", label: "Schedules", icon: CalendarClock },
    ],
  },
  {
    title: "Fleet",
    items: [
      { to: "/workers", label: "Workers", icon: Cpu },
      { to: "/dlq", label: "Dead-letter queue", icon: Inbox },
    ],
  },
  {
    title: "Observe",
    items: [
      { to: "/logs", label: "Execution logs", icon: Terminal },
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    title: "Admin",
    items: [
      { to: "/admin/users", label: "Users and roles", icon: Shield },
      { to: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function AppShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, clearSession } = useAuthStore();
  const { connected, toasts, dismissToast } = useRealtimeStore();
  const { theme, toggleTheme } = useTheme();
  const envLabel = import.meta.env.VITE_ENV_LABEL ?? "DEV";

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (
        e.key === "/" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        setCmdOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleLogout = () => {
    clearSession();
    navigate("/login");
  };

  return (
    <div className="flex min-h-screen" style={{ backgroundColor: "var(--bg-canvas)" }}>
      {/* Mobile Drawer Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        aria-label="Primary control plane navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-56 shrink-0 flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
        style={{
          backgroundColor: "var(--bg-surface-1)",
          borderRight: "1px solid var(--border-subtle)",
        }}
      >
        <div
          className="flex h-12 items-center justify-between px-4"
          style={{ borderBottom: "1px solid var(--border-subtle)" }}
        >
          <NavLink
            to="/"
            className="font-mono-num text-[15px] font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            DOJS
          </NavLink>
          <button
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <div
                className="px-2.5 pb-1.5 text-[12px] font-medium"
                style={{ color: "var(--text-muted)" }}
              >
                {group.title}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.end}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 rounded px-2.5 py-1.5 text-[13.5px] font-medium transition-colors ${
                            isActive
                              ? "bg-[var(--bg-surface-3)] text-[var(--text-primary)]"
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]"
                          }`
                        }
                      >
                        <Icon size={15} aria-hidden="true" className="shrink-0" />
                        <span>{item.label}</span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div
          className="px-3 py-3 text-[12px]"
          style={{ borderTop: "1px solid var(--border-subtle)" }}
        >
          <div className="font-medium truncate" style={{ color: "var(--text-primary)" }}>
            {user?.name ?? "Operator"}
          </div>
          <div className="font-mono-num truncate text-[11.5px]" style={{ color: "var(--text-muted)" }}>
            {user?.role ?? "VIEWER"}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="dojs-btn mt-2.5 w-full justify-start text-[12.5px]"
          >
            <LogOut size={14} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 px-4 sm:px-6 backdrop-blur-md"
          style={{
            backgroundColor: "var(--bg-surface-1)",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-8 w-8 items-center justify-center rounded border border-[var(--border-subtle)] lg:hidden"
            >
              <Menu size={16} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => navigate("/")}
              className="dojs-btn text-[12px] py-1 px-2.5"
              title="Back to Home"
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span className="hidden sm:inline">Home</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="dojs-btn text-[12px] py-1 px-2.5"
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              {theme === "dark" ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
            </button>

          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="dojs-btn min-w-0 flex-1 justify-between text-[12.5px] whitespace-nowrap sm:min-w-[200px] sm:flex-none"
            style={{ color: "var(--text-muted)" }}
          >
            <span className="inline-flex items-center gap-2">
              <Search size={13} aria-hidden="true" />
              <span>Search</span>
            </span>
            <kbd className="font-mono-num text-[11px]">Ctrl K</kbd>
          </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">
          <div className="w-full">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Live Notification Toast Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="surface-raised flex items-start justify-between gap-3 px-3.5 py-2.5 text-[13px]"
              style={{
                borderColor: t.tone === "warn" ? "var(--warn-border)" : "var(--border-strong)",
              }}
            >
              <div>
                <div className="font-medium">{t.title}</div>
                {t.detail && (
                  <div className="text-[12px]" style={{ color: "var(--text-secondary)" }}>
                    {t.detail}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(t.id)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}
