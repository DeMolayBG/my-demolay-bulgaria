import { describe, expect, it } from 'vitest';

import {
  addMonthsIso,
  applicationAge,
  candidateNameForms,
  normalizeCandidateName,
} from './applications';

describe('application rules', () => {
  it('counts whole years, the day before a birthday included', () => {
    expect(applicationAge('2014-12-24', '2026-12-24')).toBe(12);
    expect(applicationAge('2014-12-25', '2026-12-24')).toBe(11);
  });

  it('normalises names as the SQL twin does', () => {
    expect(normalizeCandidateName('  ИВАН   тестов. ')).toBe('иван тестов');
    expect(normalizeCandidateName('   ')).toBeNull();
  });

  it('lists the Latin and Cyrillic forms, without a missing middle name', () => {
    expect(
      candidateNameForms({
        firstNameEn: 'Ivan',
        middleNameEn: null,
        lastNameEn: 'Testov',
        firstNameBg: 'Иван',
        lastNameBg: 'Тестов',
      }),
    ).toEqual(['ivan testov', 'testov ivan', 'иван тестов', 'тестов иван']);
  });

  it('adds months with the Postgres clamp', () => {
    expect(addMonthsIso('2026-12-20', 12)).toBe('2027-12-20');
    expect(addMonthsIso('2027-01-31', 1)).toBe('2027-02-28');
  });
});
