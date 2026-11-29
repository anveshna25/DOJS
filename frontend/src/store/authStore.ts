import { create } from "zustand";
import type { PermissionCode, UserRole } from "@dojs/shared";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  permissions: PermissionCode[];
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  setSession: (payload: { accessToken: string; refreshToken: string; user: AuthUser }) => void;
  clearSession: () => void;
  can: (permission: PermissionCode) => boolean;
}

const STORAGE_KEY = "dojs_auth_session_v1";

function loadInitial() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { accessToken: null, refreshToken: null, user: null };
    return JSON.parse(raw) as {
      accessToken: string | null;
      refreshToken: string | null;
      user: AuthUser | null;
    };
  } catch {
    return { accessToken: null, refreshToken: null, user: null };
  }
}

const initial = loadInitial();

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: initial.accessToken,
  refreshToken: initial.refreshToken,
  user: initial.user,
  setSession: (payload) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors
    }
    set(payload);
  },
  clearSession: () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    set({ accessToken: null, refreshToken: null, user: null });
  },
  can: (permission) => {
    const u = get().user;
    if (!u) return false;
    return u.role === "ADMIN" || u.permissions.includes(permission);
  },
}));
