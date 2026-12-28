import { describe, expect, it } from 'vitest';

import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import ApplicationsPage from './ApplicationsPage';

describe('ApplicationsPage', () => {
  it("lists the Chairman's chapter only, accessibly", async () => {
    const { container } = renderWithProviders(<ApplicationsPage />, {
      route: '/applications',
      path: '/applications',
      persona: 'chapter_chairman',
    });
    const table = await screen.findByRole('table', { name: 'Membership applications' });
    expect(await within(table).findByText('Ivan Testov')).toBeVisible();
    expect(within(table).queryByText('Asen Probov')).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('filters by status from the address', async () => {
    renderWithProviders(<ApplicationsPage />, {
      route: '/applications?status=in_review',
      path: '/applications',
      persona: 'chapter_chairman',
    });
    const table = await screen.findByRole('table', { name: 'Membership applications' });
    expect(await within(table).findByText('Georgi Primerov')).toBeVisible();
    expect(within(table).queryByText('Ivan Testov')).not.toBeInTheDocument();
  });

  it('names applicants in Cyrillic for a Bulgarian reader', async () => {
    renderWithProviders(<ApplicationsPage />, {
      route: '/applications',
      path: '/applications',
      persona: 'chapter_chairman',
      lang: 'bg',
    });
    expect(await screen.findByText('Иван Тестов')).toBeVisible();
  });
});
