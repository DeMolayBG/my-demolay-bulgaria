import { describe, expect, it } from 'vitest';

import bg from './bundles/bg';
import en from './bundles/en';
import { i18n, loadLanguage, setLanguage } from './index';
import { buildResources } from './resources';

describe('per-language bundles', () => {
  it('hold exactly the strings the parity tests check', () => {
    const merged = buildResources();
    expect(bg).toEqual(merged.bg);
    expect(en).toEqual(merged.en);
  });

  it('switching language loads its strings first', async () => {
    await loadLanguage('en');
    expect(i18n.hasResourceBundle('en', 'translation')).toBe(true);
    await setLanguage('bg');
    expect(i18n.t('app.name')).toBe(bg.app && typeof bg.app === 'object' ? bg.app.name : '');
    await setLanguage('en');
    expect(i18n.t('app.name')).toBe('My DeMolay Bulgaria');
  });
});
