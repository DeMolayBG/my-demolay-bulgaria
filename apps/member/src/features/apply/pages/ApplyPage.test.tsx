import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import { addDaysIso } from '@/domain/rules/applications';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';
import { axeViolations, fireEvent, renderWithProviders, screen, summarizeViolations } from '@/test';

import ApplyPage from './ApplyPage';

const yearsAgo = (years: number) =>
  addDaysIso(toSofiaDateKey(clock.now()), -Math.round(years * 365.25) - 30);

function renderApply(lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(<ApplyPage />, {
    route: '/apply?chapter=ch-1',
    path: '/apply',
    persona: null,
    lang,
  });
}

async function fillRequired(user: ReturnType<typeof renderApply>['user'], age: number) {
  await user.type(await screen.findByLabelText(/^First name \(Latin/), 'Kaloyan');
  await user.type(screen.getByLabelText(/^Last name \(Latin/), 'Formov');
  fireEvent.change(screen.getByLabelText(/^Date of birth/), { target: { value: yearsAgo(age) } });
  await user.type(screen.getByLabelText(/^E-mail/), 'kaloyan.formov@example.org');
  await user.type(screen.getByLabelText(/^Do you believe/), 'Yes.');
  await user.type(screen.getByRole('textbox', { name: /^Sponsor\s*$/ }), 'Pavel Formov');
  await user.click(screen.getByRole('checkbox', { name: /I have read how the data/ }));
}

describe('ApplyPage', () => {
  it('shows the public form without a sign-in, accessibly, in both languages', async () => {
    const { container } = renderApply();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Apply to join DeMolay' }),
    ).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Send the application' })).toBeEnabled();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('is in Bulgarian too', async () => {
    renderApply('bg');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Кандидатствай за Дьо Моле' }),
    ).toBeVisible();
  });

  it('asks for the required answers before sending', async () => {
    const { user } = renderApply();
    await user.click(await screen.findByRole('button', { name: 'Send the application' }));
    expect(await screen.findAllByText('Enter the name in Latin letters.')).toHaveLength(2);
    expect(screen.getByText(/Answer the question about belief/)).toBeVisible();
    expect(screen.getByText(/at least one sponsor/)).toBeVisible();
  });

  it('shows the server refusal on the parent fields for a minor without a parent', async () => {
    const { user } = renderApply();
    await fillRequired(user, 15);
    await user.click(screen.getByRole('button', { name: 'Send the application' }));
    expect(
      await screen.findByText(/An applicant under 18 needs a parent or guardian with an e-mail/),
    ).toBeVisible();
    expect(db.find('applications', (a) => a.lastNameEn === 'Formov')).toHaveLength(0);
  });

  it('sends an adult application and shows the reference only', async () => {
    const { user } = renderApply();
    await fillRequired(user, 20);
    await user.click(screen.getByRole('button', { name: 'Send the application' }));
    expect(await screen.findByRole('heading', { name: 'Application sent' })).toBeVisible();
    const row = db.find('applications', (a) => a.lastNameEn === 'Formov')[0];
    expect(screen.getByTestId('reference')).toHaveTextContent(row?.reference ?? 'missing');
    expect(row?.chapterId).toBe('ch-1');
  });
});
