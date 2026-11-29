import { useAuthStore } from "../store/authStore";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1";

export interface ApiEnvelope<T> {
  ok: boolean;
  data: T;
  meta?: Record<string, unknown>;
  error?: { code: string; message: string; details?: unknown };
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshToken(): Promise<string | null> {
  const { refreshToken, setSession, clearSession } = useAuthStore.getState();
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        const json = (await res.json()) as ApiEnvelope<{
          accessToken: string;
          refreshToken: string;
          user: NonNullable<ReturnType<typeof useAuthStore.getState>["user"]>;
        }>;
        if (!res.ok || !json.ok) {
          clearSession();
          return null;
        }
        setSession(json.data);
        return json.data.accessToken;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
): Promise<{ data: T; meta?: Record<string, unknown> }> {
  const state = useAuthStore.getState();
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (!options.skipAuth && state.accessToken) {
    headers.set("authorization", `Bearer ${state.accessToken}`);
  }

  let response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && !options.skipAuth && state.refreshToken) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      headers.set("authorization", `Bearer ${newAccess}`);
      response = await fetch(`${API_BASE}${path}`, { ...options, headers });
    }
  }

  const json = (await response.json().catch(() => ({
    ok: false,
    error: { code: "PARSE_ERROR", message: `HTTP ${response.status}` },
  }))) as ApiEnvelope<T>;

  if (!response.ok || !json.ok) {
    throw new ApiClientError(
      response.status,
      json.error?.code ?? "REQUEST_FAILED",
      json.error?.message ?? `Request failed (${response.status})`,
    );
  }

  return { data: json.data, meta: json.meta };
}
