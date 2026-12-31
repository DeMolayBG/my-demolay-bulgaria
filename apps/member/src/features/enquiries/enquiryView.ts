import type { TFunction } from 'i18next';

import type { EnquiryDetail, EnquiryStatus, EnquirySummary } from '@/data/repositories';
import { i18n } from '@/i18n';
import { paths } from '@/lib/routes';

const DAY_MS = 86_400_000;
/** "Waiting for N days" is shown once a new enquiry is this many full days old. */
const WAITING_FROM_DAYS = 3;

export const enquiryName = (e: Pick<EnquirySummary, 'firstName' | 'lastName'>): string =>
  [e.firstName, e.lastName].filter(Boolean).join(' ');

export function waitingDays(
  e: Pick<EnquirySummary, 'status' | 'createdAt'>,
  now: Date,
): number | null {
  if (e.status !== 'new') return null;
  const days = Math.floor((now.getTime() - Date.parse(e.createdAt)) / DAY_MS);
  return days >= WAITING_FROM_DAYS ? days : null;
}

export function statusTone(status: EnquiryStatus): 'info' | 'success' | 'neutral' {
  if (status === 'new') return 'info';
  return status === 'answered' ? 'success' : 'neutral';
}

export const enquirerLabel = (t: TFunction, e: Pick<EnquirySummary, 'enquirer'>): string =>
  t(`enquiries.enquirer.${e.enquirer}`);

/** At 12 or 13 the parent is contacted, never the boy. */
export const isUnder14 = (e: Pick<EnquirySummary, 'ageBand'>): boolean => e.ageBand === '12_13';

export function contactOf(e: EnquiryDetail): { email: string | null; phone: string | null } {
  return isUnder14(e)
    ? { email: e.parentEmail, phone: e.parentPhone }
    : { email: e.email, phone: e.phone };
}

/**
 * The link that opens the person's own mail app, written in the enquirer's language. The address is
 * encoded: a typed one such as `a@b.co?bcc=…` must not add fields to the message.
 */
export function mailtoHref(e: EnquiryDetail, email: string, origin: string): string {
  const t = i18n.getFixedT(e.locale);
  const variant = isUnder14(e) ? 'parent' : e.enquirer === 'young_man' ? 'youth' : 'adult';
  const link = `${origin}${paths.apply(e.chapterId ? { chapter: e.chapterId } : undefined)}`;
  const params = { name: isUnder14(e) ? enquiryName(e) : e.firstName };
  const body = [
    t(`enquiries.mail.${variant}.greeting`, params),
    '',
    t(`enquiries.mail.${variant}.intro`, params),
    '',
    t(`enquiries.mail.${variant}.apply`),
    link,
    '',
  ].join('\r\n');
  const address = encodeURIComponent(email).replaceAll('%40', '@');
  return `mailto:${address}?subject=${encodeURIComponent(t('enquiries.mail.subject'))}&body=${encodeURIComponent(body)}`;
}

export const telHref = (phone: string): string => `tel:${phone.replace(/[^0-9+]/g, '')}`;
