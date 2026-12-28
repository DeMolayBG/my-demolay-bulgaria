import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';

import { DEMO_USER_IDS } from '@/data/mock/seed/demoAccounts';
import { db } from '@/data/store';
import { TOUR_KEYS, type TourKey } from '@/domain';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import { GettingStartedLinks } from './components/GettingStartedLinks';
import { IntroProvider } from './IntroProvider';

type Persona = 'active_member' | 'parent';
const USER: Record<Persona, string> = {
  active_member: DEMO_USER_IDS.active_member,
  parent: DEMO_USER_IDS.parent,
};

/** Records every tour set as seen except the given keys, as if the role tips were finished. */
function tourFinished(persona: Persona, except: TourKey[] = ['welcome', 'install']) {
  const userId = USER[persona];
  db.upsert('toursSeen', {
    id: userId,
    userId,
    keys: TOUR_KEYS.filter((key) => !except.includes(key)),
    updatedAt: '2026-12-28T09:00:00.000Z',
  });
}

const seenKeys = (persona: Persona) => db.get('toursSeen', USER[persona])?.keys ?? [];

function renderIntro(persona: Persona = 'active_member', lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(
    <IntroProvider>
      <Routes>
        <Route path="*" element={<GettingStartedLinks />} />
      </Routes>
    </IntroProvider>,
    { route: '/', persona, lang },
  );
}

describe('IntroProvider', () => {
  it('waits while the role tips are not finished', async () => {
    renderIntro();
    expect(await screen.findByRole('button', { name: 'Welcome page' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('after the tips: the welcome page, then the install guide, each marked once', async () => {
    const user = userEvent.setup();
    tourFinished('active_member');
    renderIntro();
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to My DeMolay' });
    await within(welcome).findByTestId('welcome-page');
    for (const heading of ['What is new', 'Our rules', 'Advice', 'Requests from the leadership']) {
      expect(within(welcome).getByRole('heading', { name: heading })).toBeInTheDocument();
    }
    expect(within(welcome).getByText(/never share ritual texts/)).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(welcome))).toEqual([]);
    await user.click(within(welcome).getByRole('button', { name: 'Continue' }));

    const install = await screen.findByRole('dialog', { name: 'Add My DeMolay to your phone' });
    expect(within(install).getByRole('heading', { name: 'Computer' })).toBeInTheDocument();
    expect(within(install).getByText(/install icon at the right end/)).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(install))).toEqual([]);
    await user.click(within(install).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(seenKeys('active_member')).toEqual(expect.arrayContaining(['welcome', 'install']));
  });

  it('Escape marks nothing and stops the sequence for the session', async () => {
    const user = userEvent.setup();
    tourFinished('active_member');
    renderIntro();
    await screen.findByRole('dialog', { name: 'Welcome to My DeMolay' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(seenKeys('active_member')).not.toContain('welcome');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the text an administrator stored in place of the default', async () => {
    tourFinished('active_member');
    db.upsert('appSettings', { id: 'welcome_rules_member_en', value: 'Be kind.\n- Rule one' });
    renderIntro();
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to My DeMolay' });
    expect(await within(welcome).findByText('Be kind.')).toBeInTheDocument();
    expect(within(welcome).getByText('Rule one').tagName).toBe('LI');
    expect(within(welcome).queryByText(/never share ritual texts/)).not.toBeInTheDocument();
  });

  it('addresses a parent formally in Bulgarian', async () => {
    tourFinished('parent');
    renderIntro('parent', 'bg');
    const welcome = await screen.findByRole('dialog', { name: 'Добре дошли в My DeMolay' });
    expect(
      await within(welcome).findByText(/Закритите работи са само за членове/),
    ).toBeInTheDocument();
  });

  it('opens the welcome page and the install guide again from the links', async () => {
    const user = userEvent.setup();
    tourFinished('active_member', []);
    renderIntro();
    await user.click(await screen.findByRole('button', { name: 'Welcome page' }));
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to My DeMolay' });
    await user.click(within(welcome).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Add the app to your phone' }));
    expect(
      await screen.findByRole('dialog', { name: 'Add My DeMolay to your phone' }),
    ).toBeInTheDocument();
  });
});
