import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isValidIban } from '@/domain/rules/dues';

import {
  FOUNDATION_PAYMENT_DETAILS,
  FOUNDATION_RECEIPT_IDENTITY,
  cardPaymentsAvailable,
  foundationAddressLine,
} from './foundation';

const ROOT = path.join(import.meta.dirname, '../../../..');
const SEARCHED = ['apps/member/src', 'apps/web', 'packages'].map((dir) => path.join(ROOT, dir));
const HOME = path.join('packages', 'domain', 'src', 'foundation.ts');
const SKIPPED = new Set(['node_modules', '.next', 'dist', 'test-results', 'playwright-report']);

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (SKIPPED.has(name)) return [];
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

describe('the Foundation configuration', () => {
  it('holds a valid IBAN and the receipt identity', () => {
    expect(isValidIban(FOUNDATION_PAYMENT_DETAILS.iban)).toBe(true);
    expect(FOUNDATION_PAYMENT_DETAILS.bic).toBe('UNCRBGSF');
    expect(FOUNDATION_RECEIPT_IDENTITY.registrationNumber).toBe('207264054');
    expect(foundationAddressLine()).toBe(
      'гр. София, п.к. 1680, р-н Красно село, ж.к. Борово, ул. Невестина скала № 16',
    );
  });

  it('names the IBAN in one file only, across both apps and the packages', () => {
    const iban = FOUNDATION_PAYMENT_DETAILS.iban;
    const grouped = iban.replace(/(.{4})/g, '$1 ').trim();
    const offenders = SEARCHED.flatMap(files)
      .filter((f) => /\.(ts|tsx|json|css|html|md|mdx)$/.test(f) && !f.endsWith(HOME))
      .filter((f) => {
        const text = readFileSync(f, 'utf8');
        return text.includes(iban) || text.includes(grouped);
      });
    expect(offenders).toEqual([]);
  });

  it('offers cards only when the build switch is on and the server is ready', () => {
    expect(cardPaymentsAvailable('on', 'ready')).toBe(true);
    expect(cardPaymentsAvailable('on', 'disabled')).toBe(false);
    expect(cardPaymentsAvailable('off', 'ready')).toBe(false);
    expect(cardPaymentsAvailable(undefined, 'ready')).toBe(false);
  });
});
