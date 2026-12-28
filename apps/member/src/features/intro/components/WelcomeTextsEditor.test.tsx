import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import { axeViolations, renderWithProviders, screen, summarizeViolations, waitFor } from '@/test';

import { WelcomeTextsEditor } from './WelcomeTextsEditor';

describe('WelcomeTextsEditor', () => {
  it('shows the default text, stores a change and stores nothing for an unchanged section', async () => {
    const user = userEvent.setup();
    const view = renderWithProviders(<WelcomeTextsEditor />, { persona: 'sysadmin' });
    await user.click(screen.getByText('Welcome page'));
    await user.click(screen.getByRole('radio', { name: 'English' }));
    const rules = await screen.findByRole('textbox', { name: 'Our rules' });
    expect((rules as HTMLTextAreaElement).value).toMatch(/never share ritual texts/);
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);

    await user.clear(rules);
    await user.type(rules, 'Be kind to everyone.');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(db.get('appSettings', 'welcome_rules_member_en')?.value).toBe('Be kind to everyone.'),
    );
    expect(db.get('appSettings', 'welcome_advice_member_en')).toBeUndefined();

    await user.click(screen.getAllByRole('button', { name: 'Use the default text' })[1]!);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(db.get('appSettings', 'welcome_rules_member_en')).toBeUndefined());
  });
});
