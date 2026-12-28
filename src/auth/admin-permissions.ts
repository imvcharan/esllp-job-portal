import { SetMetadata } from "@nestjs/common";

export const ADMIN_PERMISSION_KEYS = [
  "jobs",
  "employers",
  "reports",
  "support",
  "content",
  "analytics",
  "operations",
  "notifications",
  "billing",
] as const;

export type AdminPermissionKey = (typeof ADMIN_PERMISSION_KEYS)[number];
export const ADMIN_PERMISSIONS_KEY = "admin_permissions";

export const AdminPermissions = (...permissions: AdminPermissionKey[]) =>
  SetMetadata(ADMIN_PERMISSIONS_KEY, permissions);
