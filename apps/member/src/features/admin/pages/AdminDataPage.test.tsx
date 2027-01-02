import { beforeEach, describe, expect, it, vi } from 'vitest';

import { auditEntries } from '@/data/mock/testing';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
  type RenderWithProvidersOptions,
} from '@/test';

import AdminDataPage from './AdminDataPage';

const captured: Blob[] = [];
vi.mock('../audit/download', () => ({
  downloadBlob: (blob: Blob) => {
    captured.push(blob);
  },
}));

function renderData(options: RenderWithProvidersOptions = {}) {
  const { route = '/admin/data', persona = 'sysadmin', ...rest } = options;
  return renderWithProviders(<AdminDataPage />, { route, path: '/admin/data', persona, ...rest });
}

describe('AdminDataPage', { timeout: 40_000 }, () => {
  beforeEach(() => {
    captured.length = 0;
  });

  it('lists the people table by default, read-only, with a link to the audit log', async () => {
    const view = renderData();
    expect(await screen.findByText(/^\d+ rows?/)).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'DeM ID' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the audit log' })).toHaveAttribute(
      'href',
      '/admin/audit',
    );
    expect(screen.queryByRole('button', { name: /edit|delete|save/i })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
  });

  it('switches table from the picker and audits each view', async () => {
    const { user } = renderData();
    await screen.findByRole('table');
    const before = auditEntries('data.browsed').length;
    await user.click(screen.getByRole('combobox', { name: 'Table' }));
    await user.click(await screen.findByRole('option', { name: 'Chapters' }));
    expect(await screen.findByRole('columnheader', { name: 'Name (BG)' })).toBeInTheDocument();
    await waitFor(() => expect(auditEntries('data.browsed').length).toBeGreaterThan(before));
    expect(auditEntries('data.browsed')[0]?.entityId).toBe('chapters');
  });

  it('opens from the URL with filters and shows the Bulgarian labels by default', async () => {
    renderData({ route: '/admin/data?table=members&status=active', lang: 'bg' });
    expect(
      await screen.findByRole('columnheader', { name: 'Потребителско име' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Статус' })).toHaveTextContent('Активен');
  });

  it('asks for a confirmation that names minors before exporting their data', async () => {
    const { user } = renderData({ route: '/admin/data?table=members' });
    expect(await screen.findByText(/concern minors/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/holds data of minors/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Export, including minors' }));
    await waitFor(() => expect(captured).toHaveLength(1));
    const text = await captured[0]!.text();
    expect(text).toContain('Username');
    expect(auditEntries('data.exported')[0]?.metadata).toMatchObject({ minors: true });
  });

  it('exports a table without minors with a plain confirmation', async () => {
    const { user } = renderData({ route: '/admin/data?table=chapters' });
    await screen.findByRole('columnheader', { name: 'Name (BG)' });
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(captured).toHaveLength(1));
    expect(auditEntries('data.exported')[0]?.metadata).toMatchObject({
      table: 'chapters',
      minors: false,
    });
  });
});
