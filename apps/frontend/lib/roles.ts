import type { UserRole } from "@cba/types";

/** Same order as ROLE_ORDER in apps/backend/app/modules/ops/deps.py. */
const RANK: Record<UserRole, number> = { member: 0, pm: 1, director: 2, recruitment: 3, eboard: 4 };

/** True if `role` is `min` or higher, matching the backend's require_role. */
export function hasRole(role: string | null | undefined, min: UserRole): boolean {
  return role != null && role in RANK && RANK[role as UserRole] >= RANK[min];
}
