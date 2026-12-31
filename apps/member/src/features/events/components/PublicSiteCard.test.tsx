import { describe, expect, it } from 'vitest';

import { createMockEventRepository } from '@/data/mock/repositories/eventRepository';
import { DEMO_USER_IDS } from '@/data/mock/seed/demoAccounts';
import { signInAs } from '@/data/mock/testing';
import { db } from '@/data/store';
import type { DemoPersonaId, Locale } from '@/domain';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import EventDetailPage from '../pages/EventDetailPage';

const EVENT = 'ev-ch1-installation';

function renderDetail(persona: DemoPersonaId, lang: Locale = 'en', eventId = EVENT) {
  return renderWithProviders(<EventDetailPage />, {
    route: `/events/${eventId}`,
    path: '/events/:eventId',
    persona,
    lang,
  });
}

const card = (name = 'Public site') => screen.findByRole('region', { name });

describe('PublicSiteCard', () => {
  it('shows and removes the event, filling in the chapter city', async () => {
    const { user } = renderDetail('chapter_chairman');
    const region = await card();
    expect(within(region).getByLabelText('City (Bulgarian)')).toHaveValue('София');
    const english = within(region).getByLabelText('City (English)');
    expect(english).toHaveValue('Sofia');
    expect(within(region).getByTestId('public-preview-en')).toHaveTextContent('Sofia · ');

    await user.clear(english);
    await user.click(within(region).getByRole('button', { name: 'Show on the public website' }));
    expect(await within(region).findByText('Enter the city.')).toBeInTheDocument();
    expect(english).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(english).toHaveFocus());

    await user.type(english, 'Sofia');
    await user.click(within(region).getByRole('button', { name: 'Show on the public website' }));
    expect(
      await within(region).findByText('This event is on the public website.'),
    ).toBeInTheDocument();
    expect(within(region).getByText(/^Approved by /)).toBeInTheDocument();
    await waitFor(() =>
      expect(within(region).getByText('This event is on the public website.')).toHaveFocus(),
    );

    await user.click(
      within(region).getByRole('button', { name: 'Remove from the public website' }),
    );
    expect(
      await within(region).findByText('This event is not on the public website.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(within(region).getByText('This event is not on the public website.')).toHaveFocus(),
    );
  });

  it('starts with an empty city for a national event', async () => {
    const national = db.find('events', (e) => e.scope === 'national' && e.status === 'published');
    const upcoming = national.find((e) => e.startsAt > new Date().toISOString())!;
    renderDetail('sysadmin', 'en', upcoming.id);
    const region = await card();
    expect(within(region).getByLabelText('City (English)')).toHaveValue('');
    expect(within(region).getByTestId('public-preview-en')).toHaveTextContent('National');
  });

  it.each([
    ['status', 'draft', /Only a published event/],
    ['status', 'cancelled', /Only a published event/],
    ['kind', 'closed_work', /Only a public ceremony/],
  ] as const)('says what is missing when the %s is %s', async (field, value, message) => {
    db.update('events', EVENT, (e) => ({ ...e, [field]: value }));
    renderDetail('chapter_chairman');
    const region = await card();
    expect(within(region).getByText(message)).toBeInTheDocument();
    expect(
      within(region).getByRole('button', { name: 'Show on the public website' }),
    ).toBeDisabled();
  });

  it('says when a title or the age is missing', async () => {
    db.update('events', EVENT, (e) => ({ ...e, translations: { en: e.translations.en! } }));
    db.update('members', DEMO_USER_IDS.chapter_chairman, (m) => ({
      ...m,
      private: { ...m.private, birthDate: null },
    }));
    renderDetail('chapter_chairman');
    const region = await card();
    expect(within(region).getByText(/aged 18 or over/)).toBeInTheDocument();
    expect(within(region).getByText(/a title in Bulgarian and in English/)).toBeInTheDocument();
  });

  it('says that an edit removed the event', async () => {
    signInAs('chapter_chairman');
    await createMockEventRepository().setPublicSite(EVENT, true, { en: 'Sofia', bg: 'София' });
    db.update('events', EVENT, (e) => ({ ...e, obligatoryDay: 'devotional' }));
    renderDetail('chapter_chairman');
    expect(
      within(await card()).getByText(/removed it from the public website/),
    ).toBeInTheDocument();
  });

  it.each(['active_member', 'parent', 'chapter_secretary', 'chapter_treasurer'] as const)(
    'is not there for %s',
    async (persona) => {
      renderDetail(persona);
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('region', { name: 'Public site' })).not.toBeInTheDocument();
    },
  );

  it.each([
    ['en', 'Public site'],
    ['bg', 'Публичен сайт'],
  ] as const)('has both previews and no violations in %s', async (lang, name) => {
    const { container } = renderDetail('chapter_chairman', lang);
    const region = await card(name);
    expect(within(region).getByTestId('public-preview-bg')).toHaveAttribute('lang', 'bg');
    expect(within(region).getByTestId('public-preview-en')).toHaveAttribute('lang', 'en');
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });
});
