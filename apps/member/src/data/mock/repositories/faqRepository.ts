import { can } from '@/auth/policy';
import { ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { FaqRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject, type FaqItemRow } from '@/data/store';
import {
  FAQ_ANSWER_MAX,
  FAQ_MAX_ITEMS,
  FAQ_QUESTION_MAX,
  WELCOME_SECTIONS,
  WELCOME_TEXT_MAX,
  type AuditAction,
  type FaqItem,
  type Subject,
  type WelcomeTexts,
} from '@/domain';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';

import { msg } from '../helpers';

/**
 * The help center, emulating `list_faq`, `faq_list_all`, `faq_upsert`, `faq_delete`, `faq_reorder`,
 * `get_support_email`, `set_setting`, `welcome_texts` and `set_welcome_texts` (20260101970205, 970230,
 * 980500): same rules, order and error keys.
 * Each write is audited once with ids only (never a text or the address).
 */
const TOKEN = '{support_email}';
const EMAIL =
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/** As internal.faq_resolve: the address in place of the token, or the "or at …" clause dropped. */
export function resolveFaqText(text: string, email: string): string {
  if (email) return text.split(TOKEN).join(email);
  return text
    .replace(/,?\s+(or at|или на)\s+\{support_email\}/g, '')
    .split(TOKEN)
    .join('');
}

function member(): Subject {
  const subject = requireSubject();
  if (subject.accountStatus !== 'active') throw new ForbiddenError('account_inactive');
  return subject;
}

function manager(): Subject {
  const subject = member();
  if (!can(subject, 'help.manage', { chapterId: null, level: 'national' })) {
    throw new ForbiddenError('permission_denied', undefined, 'faqDb.errors.forbidden');
  }
  return subject;
}

const supportEmail = (): string => db.get('appSettings', 'support_email')?.value ?? '';

/** As welcome_texts_json: `welcome_<section>_<audience>_<lang>` keys, '' where nothing is stored. */
const SECTION_KEY: Record<(typeof WELCOME_SECTIONS)[number], string> = {
  whatsNew: 'whats_new',
  rules: 'rules',
  advice: 'advice',
  requests: 'requests',
};
const welcomeKey = (section: (typeof WELCOME_SECTIONS)[number], audience: string, lang: string) =>
  `welcome_${SECTION_KEY[section]}_${audience}_${lang}`;
function welcomeTexts(): WelcomeTexts {
  const read = (audience: string, lang: string) =>
    Object.fromEntries(
      WELCOME_SECTIONS.map((section) => [
        section,
        db.get('appSettings', welcomeKey(section, audience, lang))?.value ?? '',
      ]),
    ) as WelcomeTexts['member']['en'];
  return {
    member: { en: read('member', 'en'), bg: read('member', 'bg') },
    parent: { en: read('parent', 'en'), bg: read('parent', 'bg') },
  };
}
const ordered = (): FaqItemRow[] => db.list('faqItems').sort((a, b) => a.position - b.position);

function toItem(row: FaqItemRow, email: string | null): FaqItem {
  const answer =
    email === null
      ? { en: row.answerEn, bg: row.answerBg }
      : { en: resolveFaqText(row.answerEn, email), bg: resolveFaqText(row.answerBg, email) };
  return {
    id: row.id,
    position: row.position,
    question: { en: row.questionEn, bg: row.questionBg },
    answer,
    published: row.published,
    updatedAt: row.updatedAt,
  };
}

function audit(
  subject: Subject,
  action: AuditAction,
  entityType: 'faq_item' | 'setting',
  entityId: string,
  summaryKey: string,
  metadata: Record<string, string | number | boolean>,
) {
  appendAudit(subject, {
    action,
    entityType,
    entityId,
    chapterId: null,
    summary: msg(`messages.audit.${summaryKey}`),
    metadata,
  });
}

export function createMockFaqRepository(): FaqRepository {
  return {
    list: () =>
      mockCall(() => {
        member();
        const email = supportEmail();
        return ordered()
          .filter((row) => row.published)
          .map((row) => toItem(row, email));
      }),

    listAll: () =>
      mockCall(() => {
        manager();
        return ordered().map((row) => toItem(row, null));
      }),

    upsert: (id, input) =>
      mockCall(() => {
        const subject = manager();
        const text = {
          questionBg: input.questionBg.trim(),
          questionEn: input.questionEn.trim(),
          answerBg: input.answerBg.trim(),
          answerEn: input.answerEn.trim(),
        };
        const errors: Record<string, string> = {};
        const bad = (value: string, max: number) => value.length < 3 || value.length > max;
        if (bad(text.questionBg, FAQ_QUESTION_MAX)) errors.questionBg = 'faqDb.errors.invalidInput';
        if (bad(text.questionEn, FAQ_QUESTION_MAX)) errors.questionEn = 'faqDb.errors.invalidInput';
        if (bad(text.answerBg, FAQ_ANSWER_MAX)) errors.answerBg = 'faqDb.errors.invalidInput';
        if (bad(text.answerEn, FAQ_ANSWER_MAX)) errors.answerEn = 'faqDb.errors.invalidInput';
        if (Object.keys(errors).length > 0)
          throw new ValidationError(errors, 'faqDb.errors.invalidInput');
        const now = clock.nowIso();
        let row: FaqItemRow;
        if (id === null) {
          const rows = ordered();
          if (rows.length >= FAQ_MAX_ITEMS) throw new ValidationError({}, 'faqDb.errors.tooMany');
          row = {
            id: createId('faq'),
            position: (rows.at(-1)?.position ?? 0) + 1,
            ...text,
            published: input.published,
            updatedAt: now,
            updatedBy: subject.userId,
          };
        } else {
          const existing = db.get('faqItems', id);
          if (!existing) throw new NotFoundError('faq_item', id);
          row = {
            ...existing,
            ...text,
            published: input.published,
            updatedAt: now,
            updatedBy: subject.userId,
          };
        }
        db.upsert('faqItems', row);
        audit(
          subject,
          id === null ? 'faq.created' : 'faq.updated',
          'faq_item',
          row.id,
          id === null ? 'faqCreated' : 'faqUpdated',
          { published: row.published },
        );
        return toItem(row, null);
      }),

    remove: (id) =>
      mockCall(() => {
        const subject = manager();
        if (!db.get('faqItems', id)) throw new NotFoundError('faq_item', id);
        db.remove('faqItems', id);
        audit(subject, 'faq.deleted', 'faq_item', id, 'faqDeleted', {});
      }),

    reorder: (ids) =>
      mockCall(() => {
        const subject = manager();
        const rows = ordered();
        const known = new Set(rows.map((r) => r.id));
        if (
          ids.length !== rows.length ||
          new Set(ids).size !== ids.length ||
          ids.some((id) => !known.has(id))
        ) {
          throw new ValidationError(
            { ids: 'faqDb.errors.invalidInput' },
            'faqDb.errors.invalidInput',
          );
        }
        const now = clock.nowIso();
        ids.forEach((id, index) => {
          const row = db.get('faqItems', id)!;
          if (row.position !== index + 1)
            db.upsert('faqItems', {
              ...row,
              position: index + 1,
              updatedAt: now,
              updatedBy: subject.userId,
            });
        });
        audit(subject, 'faq.reordered', 'faq_item', 'all', 'faqReordered', { count: ids.length });
        return ordered().map((row) => toItem(row, null));
      }),

    supportEmail: () =>
      mockCall(() => {
        member();
        return supportEmail();
      }),

    setSupportEmail: (value) =>
      mockCall(() => {
        const subject = manager();
        const next = value.trim();
        if (next.length > 254)
          throw new ValidationError(
            { value: 'faqDb.errors.invalidInput' },
            'faqDb.errors.invalidInput',
          );
        if (next !== '' && !EMAIL.test(next)) {
          throw new ValidationError(
            { value: 'faqDb.errors.invalidEmail' },
            'faqDb.errors.invalidEmail',
          );
        }
        if (next === '') db.remove('appSettings', 'support_email');
        else db.upsert('appSettings', { id: 'support_email', value: next });
        audit(subject, 'setting.changed', 'setting', 'support_email', 'settingChanged', {
          key: 'support_email',
        });
        return next;
      }),

    welcomeTexts: () =>
      mockCall(() => {
        member();
        return welcomeTexts();
      }),

    setWelcomeTexts: (audience, language, texts) =>
      mockCall(() => {
        const subject = manager();
        if (!['member', 'parent'].includes(audience)) {
          throw new ValidationError(
            { audience: 'faqDb.errors.invalidInput' },
            'faqDb.errors.invalidInput',
          );
        }
        if (!['en', 'bg'].includes(language)) {
          throw new ValidationError(
            { lang: 'faqDb.errors.invalidInput' },
            'faqDb.errors.invalidInput',
          );
        }
        for (const section of WELCOME_SECTIONS) {
          if (
            typeof texts[section] !== 'string' ||
            texts[section].trim().length > WELCOME_TEXT_MAX
          ) {
            throw new ValidationError(
              { [section]: 'faqDb.errors.invalidInput' },
              'faqDb.errors.invalidInput',
            );
          }
        }
        for (const section of WELCOME_SECTIONS) {
          const key = welcomeKey(section, audience, language);
          const value = texts[section].trim();
          if (value === '') db.remove('appSettings', key);
          else db.upsert('appSettings', { id: key, value });
        }
        audit(
          subject,
          'setting.changed',
          'setting',
          `welcome_${audience}_${language}`,
          'settingChanged',
          {
            key: 'welcome',
            audience,
            lang: language,
          },
        );
        return welcomeTexts();
      }),
  };
}
