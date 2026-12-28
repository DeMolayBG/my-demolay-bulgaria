import { beforeEach, describe, expect, it } from 'vitest';

import { ForbiddenError, ValidationError } from '@/data/errors';
import { auditEntries, signInAs } from '@/data/mock/testing';
import { db } from '@/data/store';

import { createMockFaqRepository, resolveFaqText } from './faqRepository';

const repo = createMockFaqRepository();
const INPUT = {
  questionBg: 'Нов въпрос?',
  questionEn: 'A new question?',
  answerBg: 'Нов отговор.',
  answerEn: 'A new answer.',
  published: true,
};

describe('mock FAQ repository', () => {
  beforeEach(() => signInAs('active_member'));

  it('lists the ten seeded questions with the address resolved', async () => {
    const items = await repo.list();
    expect(items).toHaveLength(10);
    expect(items.map((i) => i.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(items[0]?.answer.en).toContain('or at support@example.org.');
    expect(items[0]?.answer.bg).toContain('или на support@example.org.');
  });

  it('drops the clause when the address is empty, in both languages', () => {
    expect(resolveFaqText('Write from Help or at {support_email}.', '')).toBe('Write from Help.');
    expect(resolveFaqText('Пиши от „Помощ“ или на {support_email}.', '')).toBe('Пиши от „Помощ“.');
    expect(resolveFaqText('Us, or at {support_email}.', '')).toBe('Us.');
  });

  it('refuses every write to a member and a parent', async () => {
    for (const persona of ['active_member', 'parent', 'chapter_chairman'] as const) {
      signInAs(persona);
      await expect(repo.listAll()).rejects.toBeInstanceOf(ForbiddenError);
      await expect(repo.upsert(null, INPUT)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(repo.setSupportEmail('x@example.org')).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('lets the system administrator create, unpublish, reorder and delete, each audited once without text', async () => {
    signInAs('sysadmin');
    const created = await repo.upsert(null, INPUT);
    expect(created.position).toBe(11);
    await repo.upsert(created.id, { ...INPUT, published: false });
    signInAs('active_member');
    expect(await repo.list()).toHaveLength(10);
    signInAs('sysadmin');
    const all = await repo.listAll();
    expect(all[0]?.answer.en).toContain('{support_email}');
    const order = [created.id, ...all.filter((i) => i.id !== created.id).map((i) => i.id)];
    expect((await repo.reorder(order))[0]?.id).toBe(created.id);
    await expect(repo.reorder(order.slice(1))).rejects.toBeInstanceOf(ValidationError);
    await repo.remove(created.id);
    for (const action of ['faq.created', 'faq.updated', 'faq.reordered', 'faq.deleted'] as const) {
      expect(auditEntries(action)).toHaveLength(1);
    }
    expect(JSON.stringify(auditEntries('faq.created'))).not.toContain('question');
  });

  it('validates both languages and caps the list at 60', async () => {
    signInAs('sysadmin');
    await expect(repo.upsert(null, { ...INPUT, questionEn: 'x' })).rejects.toMatchObject({
      fieldErrors: { questionEn: 'faqDb.errors.invalidInput' },
    });
    for (let i = 0; i < 50; i += 1) {
      db.upsert('faqItems', {
        id: `faq-fill-${i}`,
        position: 100 + i,
        questionBg: 'Въпрос',
        questionEn: 'Question',
        answerBg: 'Отговор',
        answerEn: 'Answer',
        published: true,
        updatedAt: new Date().toISOString(),
        updatedBy: null,
      });
    }
    await expect(repo.upsert(null, INPUT)).rejects.toMatchObject({
      messageKey: 'faqDb.errors.tooMany',
    });
  });

  it('sets the support address (audited with the key only) and refuses a non-address', async () => {
    signInAs('sysadmin');
    await expect(repo.setSupportEmail('not an address')).rejects.toMatchObject({
      messageKey: 'faqDb.errors.invalidEmail',
    });
    expect(await repo.setSupportEmail('help@example.org')).toBe('help@example.org');
    expect(auditEntries('setting.changed')[0]?.metadata).toEqual({ key: 'support_email' });
    signInAs('active_member');
    expect(await repo.supportEmail()).toBe('help@example.org');
  });

  describe('welcome page texts', () => {
    const TEXTS = { whatsNew: '  New things.  ', rules: '', advice: '', requests: '' };

    it('reads nothing stored by default, for every reader', async () => {
      signInAs('parent');
      const texts = await repo.welcomeTexts();
      expect(texts.member.bg).toEqual({ whatsNew: '', rules: '', advice: '', requests: '' });
      expect(Object.keys(texts)).toEqual(['member', 'parent']);
    });

    it('is written by help.manage only, trimmed, audited with the variant and not the text', async () => {
      await expect(repo.setWelcomeTexts('member', 'bg', TEXTS)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      signInAs('sysadmin');
      const saved = await repo.setWelcomeTexts('member', 'bg', TEXTS);
      expect(saved.member.bg.whatsNew).toBe('New things.');
      expect(saved.member.en.whatsNew).toBe('');
      expect(db.get('appSettings', 'welcome_whats_new_member_bg')?.value).toBe('New things.');
      const entry = auditEntries('setting.changed').at(-1);
      expect(entry?.metadata).toEqual({ key: 'welcome', audience: 'member', lang: 'bg' });

      await repo.setWelcomeTexts('member', 'bg', { ...TEXTS, whatsNew: '' });
      expect(db.get('appSettings', 'welcome_whats_new_member_bg')).toBeUndefined();
    });

    it('refuses an unknown variant and an overlong section', async () => {
      signInAs('sysadmin');
      await expect(repo.setWelcomeTexts('guest' as 'member', 'bg', TEXTS)).rejects.toBeInstanceOf(
        ValidationError,
      );
      await expect(
        repo.setWelcomeTexts('member', 'bg', { ...TEXTS, rules: 'x'.repeat(2001) }),
      ).rejects.toBeInstanceOf(ValidationError);
    });
  });
});
