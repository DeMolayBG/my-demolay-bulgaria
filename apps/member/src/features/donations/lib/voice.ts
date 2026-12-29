import { useSubject } from '@/auth';

/**
 * The i18n context of sentences that address the reader (owner's voice rule): a member reads "ти", a parent reads "вие".
 */
export function useDonorVoice(): { context?: 'parent' } {
  const subject = useSubject();
  return subject?.memberType === 'parent' ? { context: 'parent' } : {};
}
