import { describe, expect, it } from 'vitest';

import { auditEntries } from '@/data/mock/testing';
import {
  axeViolations,
  renderWithProviders,
  type RenderWithProvidersOptions,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import AdminReportsPage from './AdminReportsPage';

const HIDDEN_BODY = 'Обидна забележка (пример).';
const GROUP_LINE = 'Някой има ли бележките от миналия път?';

function renderPage(options: RenderWithProvidersOptions = {}) {
  const { route = '/admin/reports', persona = 'sysadmin', ...rest } = options;
  return renderWithProviders(<AdminReportsPage />, {
    route,
    path: '/admin/reports',
    persona,
    ...rest,
  });
}

describe('AdminReportsPage', () => {
  it('lists open reports without any message text', async () => {
    const { container } = renderPage();
    const list = await screen.findByRole('list', { name: 'Reports' });
    expect(
      within(list).getByRole('button', { name: /Chapter group: Sveta Sofia/ }),
    ).toBeInTheDocument();
    expect(within(list).getByText(/Harassment or bullying/)).toBeInTheDocument();
    expect(container.textContent).not.toContain(HIDDEN_BODY);
    expect(container.textContent).not.toContain(GROUP_LINE);
  });

  it('reads the conversation only on request, with one audit entry per read', async () => {
    const { user } = renderPage({ route: '/admin/reports?report=rep-demo-1' });
    const drawer = await screen.findByRole('dialog', { name: 'Report' });
    expect(within(drawer).getByText('This reading is recorded in the audit log.')).toBeVisible();
    expect(drawer.textContent).not.toContain(GROUP_LINE);
    expect(auditEntries('chat.report_read')).toHaveLength(0);

    await user.click(within(drawer).getByRole('button', { name: 'Read the conversation' }));
    expect(await within(drawer).findByText(GROUP_LINE)).toBeInTheDocument();
    expect(within(drawer).getByText(HIDDEN_BODY)).toBeInTheDocument();
    expect(auditEntries('chat.report_read')).toHaveLength(1);
    expect(JSON.stringify(auditEntries('chat.report_read'))).not.toContain(GROUP_LINE);

    await user.click(within(drawer).getByRole('button', { name: 'Read again' }));
    await waitFor(() => expect(auditEntries('chat.report_read')).toHaveLength(2));
  });

  it('closes a report with an outcome (audited) and moves it to Closed', async () => {
    const { user } = renderPage({ route: '/admin/reports?report=rep-demo-1' });
    const drawer = await screen.findByRole('dialog', { name: 'Report' });
    await user.click(within(drawer).getByRole('button', { name: 'Close the report' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close the report' });
    await user.click(within(dialog).getByRole('combobox', { name: /Outcome/ }));
    await user.click(await screen.findByRole('option', { name: 'Member warned' }));
    await user.click(within(dialog).getByRole('button', { name: 'Close the report' }));
    await waitFor(() => expect(auditEntries('chat.report_closed')).toHaveLength(1));
    expect(await within(drawer).findByText('Member warned')).toBeInTheDocument();
  });

  it('shows the empty state for closed reports', async () => {
    renderPage({ route: '/admin/reports?status=closed' });
    expect(await screen.findByText('No reports')).toBeInTheDocument();
  });

  for (const persona of ['chapter_chairman', 'active_member', 'national_coordinator'] as const) {
    it(`denies ${persona}`, async () => {
      renderPage({ persona });
      expect(await screen.findByRole('heading', { name: /don't have access/ })).toBeInTheDocument();
    });
  }

  it('renders in Bulgarian', async () => {
    renderPage({ lang: 'bg' });
    expect(await screen.findByRole('heading', { level: 2, name: 'Сигнали' })).toBeInTheDocument();
    expect(await screen.findByText(/Група на обител/)).toBeInTheDocument();
  });

  for (const [lang, theme] of [
    ['en', 'light'],
    ['bg', 'light'],
    ['en', 'dark'],
    ['bg', 'dark'],
  ] as const) {
    it(`has no axe violations in ${lang} (${theme})`, async () => {
      const view = renderPage({ lang, theme });
      await screen.findByRole('list', { name: lang === 'en' ? 'Reports' : 'Сигнали' });
      expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
    });
  }
});
