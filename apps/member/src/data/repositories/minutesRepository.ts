import type { ID } from '@/domain';
import type {
  AbsenceFlag,
  ApproveMinutesResult,
  Minutes,
  MinutesInput,
  MinutesQuery,
  MinutesSummary,
} from '@/domain/types/minutes';

/**
 * Chapter meeting minutes (Протокол) and their attendance list (M2e.3, M2e.4). The mock is the
 * contract; the SQL names are in brackets (band 94, `supabase/contracts/governance.ts`). Error keys
 * are `governanceDb.errors.*`; a refused approval is a ForbiddenError (`self_action` when the
 * drafter tries to approve).
 */
export interface MinutesRepository {
  /** [`list_minutes`] Newest first; drafts and submitted minutes only to those who may handle them. */
  list(query: MinutesQuery): Promise<MinutesSummary[]>;
  /** [`get_minutes`] The ballot names only with `minutes.ballot.read`. */
  get(minutesId: ID): Promise<Minutes>;
  /** [`save_minutes`] Creates (`minutesId` null) or updates a draft; audited. */
  save(minutesId: ID | null, chapterId: ID, input: MinutesInput): Promise<Minutes>;
  /** [`submit_minutes`] draft → submitted; checks the required fields and the balance. */
  submit(minutesId: ID): Promise<Minutes>;
  /** [`return_minutes`] submitted → draft with a note (5 to 500 characters). */
  returnToDraft(minutesId: ID, note: string): Promise<Minutes>;
  /** [`approve_minutes`] submitted → approved; mirrors attendance and runs the 317.9 check. */
  approve(minutesId: ID): Promise<ApproveMinutesResult>;
  /** [`reopen_minutes`] Sysadmin: approved → submitted with a reason. */
  reopen(minutesId: ID, reason: string): Promise<Minutes>;
  /** [`approve_excuse`] The Chairman approves an excuse on a row of approved minutes (317.9). */
  approveExcuse(attendanceId: ID, note: string | null): Promise<Minutes>;
  /** [`office_absence_flags`] Open 317.9 flags of a chapter, to recorders and admins. */
  absenceFlags(chapterId: ID): Promise<AbsenceFlag[]>;
}
