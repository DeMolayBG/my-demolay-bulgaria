import { usePointsConsole } from '@/data/hooks';
import type { ID, PointsConsole } from '@/domain';

/** Whether the console answers with a role for the caller: one of the four, the Chairman or the sysadmin. */
export function actsInConsole(console: PointsConsole | undefined): boolean {
  return !!console && (console.capacities.length > 0 || console.isChairman || console.isSysadmin);
}

/**
 * The console of a chapter, asked only while the feature is on. A plain brother gets `notOfficer` (a client error, never
 * retried), so the links to the console show only for those who act in it.
 */
export function useOfficerConsole(chapterId: ID | null, enabled: boolean) {
  const console = usePointsConsole(chapterId, enabled);
  return { console, acts: actsInConsole(console.data) };
}
