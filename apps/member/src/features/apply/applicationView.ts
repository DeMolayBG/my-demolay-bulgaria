import type { ApplicationStatus, ApplicationSummary } from '@/domain';

/** The applicant's name for the Chairman: Latin, else Cyrillic; null once scrubbed. */
export function applicantName(
  a: Pick<ApplicationSummary, 'firstNameEn' | 'lastNameEn' | 'firstNameBg' | 'lastNameBg'>,
  lang: string,
): string | null {
  const en = [a.firstNameEn, a.lastNameEn].filter(Boolean).join(' ');
  const bg = [a.firstNameBg, a.lastNameBg].filter(Boolean).join(' ');
  if (lang.startsWith('bg') && bg) return bg;
  return en || bg || null;
}

/** Badge tone of a status (always paired with its text). */
export function statusTone(
  status: ApplicationStatus,
): 'info' | 'warning' | 'success' | 'destructive' | 'neutral' {
  switch (status) {
    case 'submitted':
      return 'info';
    case 'in_review':
    case 'ready_for_ballot':
    case 'deferred':
      return 'warning';
    case 'elected':
    case 'initiated':
      return 'success';
    case 'rejected':
      return 'destructive';
    case 'withdrawn':
      return 'neutral';
  }
}
