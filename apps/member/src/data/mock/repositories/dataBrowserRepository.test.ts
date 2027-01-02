import { describe, expect, it } from 'vitest';

import { NATIONAL_SCOPE } from '@/auth/scope';
import { ConflictError, ForbiddenError, ValidationError } from '@/data/errors';
import { DATA_TABLE_COLUMNS, DATA_TABLES } from '@/domain';

import { auditEntries, signInAs, signInAsCustom } from '../testing';
import { createMockDataBrowserRepository } from './dataBrowserRepository';

const repo = createMockDataBrowserRepository();
const SECRET_KEYS = /token|hash|password|secret|endpoint|p256dh|provider|session/i;

describe('mock data browser', () => {
  it('returns exactly the listed columns of every table, never a secret', async () => {
    signInAs('sysadmin');
    for (const table of DATA_TABLES) {
      const page = await repo.browse(table, {}, 1);
      const expected = DATA_TABLE_COLUMNS[table].map((c) => c.key).sort();
      for (const row of page.rows) expect(Object.keys(row).sort(), table).toEqual(expected);
      expect(
        expected.filter((k) => SECRET_KEYS.test(k)),
        table,
      ).toEqual([]);
      expect(page.pageSize).toBe(25);
      expect(page.rows.length).toBeLessThanOrEqual(25);
    }
  });

  it('refuses everyone but the system administrator', async () => {
    for (const persona of ['active_member', 'chapter_chairman', 'national_coordinator'] as const) {
      signInAs(persona);
      await expect(repo.browse('people', {}, 1)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(repo.exportRows('people', {}, { confirmMinors: true })).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    }
    for (const role of ['exec_director', 'nat_rep', 'nat_sec'] as const) {
      signInAsCustom({ roles: [{ role, scope: NATIONAL_SCOPE }] });
      await expect(repo.browse('members', {}, 1)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('audits each view with the filter keys only, never the search text', async () => {
    signInAs('sysadmin');
    const before = auditEntries('data.browsed').length;
    await repo.browse('members', { search: 'Petrov', status: 'active' }, 1);
    const entries = auditEntries('data.browsed');
    expect(entries).toHaveLength(before + 1);
    const entry = entries[0]!;
    expect(entry.entityType).toBe('data_table');
    expect(entry.entityId).toBe('members');
    expect(entry.metadata).toMatchObject({ table: 'members', filterKeys: ['search', 'status'] });
    expect(JSON.stringify(entry)).not.toContain('Petrov');
  });

  it('filters by search, chapter and status', async () => {
    signInAs('sysadmin');
    const all = await repo.browse('members', {}, 1);
    const first = all.rows[0]!;
    const found = await repo.browse('members', { search: String(first.username) }, 1);
    expect(found.rows.map((r) => r.userId)).toContain(first.userId);
    const inChapter = await repo.browse('members', { chapterId: String(first.chapterId) }, 1);
    expect(inChapter.rows.every((r) => r.chapterId === first.chapterId)).toBe(true);
    const active = await repo.browse('members', { status: 'active' }, 1);
    expect(active.rows.every((r) => r.status === 'active')).toBe(true);
    await expect(repo.browse('members', { status: 'Bad Value' }, 1)).rejects.toBeInstanceOf(
      ValidationError,
    );
  });

  it('refuses an export with minors unless confirmed, and flags the confirmed one', async () => {
    signInAs('sysadmin');
    const page = await repo.browse('members', {}, 1);
    expect(page.minorRows).toBeGreaterThan(0);
    await expect(repo.exportRows('members', {}, { confirmMinors: false })).rejects.toBeInstanceOf(
      ConflictError,
    );
    const result = await repo.exportRows('members', {}, { confirmMinors: true });
    expect(result.rows.length).toBe(result.total);
    expect(auditEntries('data.exported')[0]?.metadata).toMatchObject({
      table: 'members',
      minors: true,
    });
    const chapters = await repo.exportRows('chapters', {}, { confirmMinors: false });
    expect(chapters.minorRows).toBe(0);
    expect(auditEntries('data.exported')[0]?.metadata).toMatchObject({ minors: false });
  });

  it('names a donor only when the donor chose to be named', async () => {
    signInAs('sysadmin');
    const page = await repo.browse('donations', {}, 1);
    for (const row of page.rows) if (row.named === false) expect(row.donorName).toBeNull();
  });
});
