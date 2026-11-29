import { ROLE_PERMISSION_MAP, type PermissionCode, type UserRole } from "./enums";

export function hasPermission(role: UserRole, permission: PermissionCode): boolean {
  return ROLE_PERMISSION_MAP[role]?.includes(permission) ?? false;
}

export function getPermissionsForRole(role: UserRole): readonly PermissionCode[] {
  return ROLE_PERMISSION_MAP[role] ?? [];
}
