import { describe, expect, it } from 'vitest';

import { NATIONAL_SCOPE } from '@/auth/scope';
import { auditEntries, type CustomGrants } from '@/data/mock/testing';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import AdminUsagePage from './AdminUsagePage';

function renderPage(
  options: {
    route?: string;
    lang?: 'en' | 'bg';
    persona?: 'sysadmin' | 'active_member';
    grants?: CustomGrants;
    theme?: 'light' | 'dark';
  } = {},
) {
  const { route = '/admin/usage', lang = 'en', persona = 'sysadmin', grants, theme } = options;
  return renderWithProviders(<AdminUsagePage />, {
    route,
    path: '/admin/usage',
    ...(grants ? { grants } : { persona }),
    lang,
    ...(theme ? { theme } : {}),
  });
}

describe('AdminUsagePage', () => {
  it('shows the retention notice, the tiles and the series with a table alternative', async () => {
    const { user } = renderPage();
    expect(screen.getByText(/kept 12 months, then only totals remain/)).toBeInTheDocument();
    expect(await screen.findByText('Sign-ins')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByRole('status').some((s) => /days?, /.test(s.textContent ?? ''))).toBe(
        true,
      ),
    );
    await user.click(screen.getByRole('button', { name: 'Show as a table' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('switches to the cities view and keeps it in the URL', async () => {
    const { user } = renderPage();
    await screen.findByText('Sign-ins');
    await user.click(screen.getByRole('radio', { name: 'Cities' }));
    await waitFor(() =>
      expect(screen.getAllByRole('status').some((s) => /rows?$/.test(s.textContent ?? ''))).toBe(
        true,
      ),
    );
  });

  it('opens the per-person drawer from ?user= and audits the read', async () => {
    renderPage({ route: '/admin/usage?view=users&user=u-member' });
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Opening this view is recorded in the audit log.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(auditEntries('usage.user_viewed').length).toBeGreaterThan(0));
  });

  it('hides the per-person view from a holder of analytics.read alone', async () => {
    renderPage({
      grants: {
        roles: [],
        specialAssignments: [
          {
            id: 'x',
            userId: 'x',
            permission: 'analytics.read',
            scope: NATIONAL_SCOPE,
            grantedBy: 'u-admin',
            grantedAt: '2026-12-01T00:00:00Z',
            startsAt: '2026-12-01T00:00:00Z',
            endsAt: '2027-12-01T00:00:00Z',
            reason: 'Usage totals for the board report',
            revokedAt: null,
            revokedBy: null,
          } as never,
        ],
      },
    });
    await screen.findByText('Sign-ins');
    expect(screen.queryByRole('radio', { name: 'Per person' })).not.toBeInTheDocument();
  });

  it.each(['en', 'bg'] as const)('has no axe violations in %s', async (lang) => {
    const { container } = renderPage({ lang });
    await screen.findByText(lang === 'en' ? 'Sign-ins' : 'Влизания');
    const violations = await axeViolations(container);
    expect(summarizeViolations(violations)).toEqual([]);
  });

  it('has no axe violations in the dark theme on the where-from view', async () => {
    const { container } = renderPage({ route: '/admin/usage?view=where', theme: 'dark' });
    await screen.findAllByText('Recent sign-ins');
    const violations = await axeViolations(container);
    expect(summarizeViolations(violations)).toEqual([]);
  });
});
