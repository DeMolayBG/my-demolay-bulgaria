import { usePointsConsole, usePointsMyRole } from '@/data/hooks';
import type { ID, PointsConsole, PointsMyRole } from '@/domain';

/** Whether the caller has a role in the console: one of the four, the Chairman or the sysadmin. */
export function actsInConsole(role: PointsConsole | PointsMyRole | undefined): boolean {
  return !!role && (role.capacities.length > 0 || role.isChairman || role.isSysadmin);
}

/**
 * The console of a chapter, asked only while the feature is on and only for those who act in it. The caller's own role
 * comes first from `points_my_role` (open to every member), so a plain brother never asks the console and never gets
 * `notOfficer`; the links to the console show only for those who act in it.
 */
export function useOfficerConsole(chapterId: ID | null, enabled: boolean) {
  const role = usePointsMyRole(chapterId, enabled);
  const acts = actsInConsole(role.data);
  const console = usePointsConsole(chapterId, enabled && acts);
  return { console, acts };
}
