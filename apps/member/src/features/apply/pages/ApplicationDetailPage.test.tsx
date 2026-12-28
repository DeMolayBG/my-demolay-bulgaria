import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import ApplicationDetailPage from './ApplicationDetailPage';

function renderDetail(id: string, persona: 'chapter_chairman' | 'sysadmin' = 'chapter_chairman') {
  return renderWithProviders(<ApplicationDetailPage />, {
    route: `/applications/${id}`,
    path: '/applications/:applicationId',
    persona,
  });
}

describe('ApplicationDetailPage', () => {
  it('shows the facts and the confidential summary, and the Chairman opens the full answers', async () => {
    const { container, user } = renderDetail('app-ivan');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ivan Testov' })).toBeVisible();
    expect(screen.getByText('Petar Testov')).toBeVisible();
    expect(screen.getByText('The belief question is answered.')).toBeVisible();
    expect(container.textContent).not.toContain('Yes, I do.');
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
    // owner decision 2026-12-28: the Chapter Chairman reads the full application
    await user.click(screen.getByRole('button', { name: 'Read the full confidential answers' }));
    expect(await screen.findByText('Yes, I do.')).toBeVisible();
  });

  it('starts the review and records a reading', async () => {
    const { user } = renderDetail('app-ivan');
    await user.click(await screen.findByRole('button', { name: 'Start review' }));
    await user.click(await screen.findByRole('button', { name: 'Record: First reading' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record the First reading' });
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/First reading/)).toBeVisible();
    expect(db.get('applications', 'app-ivan')?.firstReadingOn).not.toBeNull();
  });

  it('records the ballot from approved minutes, then the initiation', async () => {
    const { user } = renderDetail('app-candidate');
    await user.click(await screen.findByRole('button', { name: 'Record the ballot' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record the ballot' });
    await user.click(await within(dialog).findByRole('combobox', { name: /^Minutes/ }));
    const options = await screen.findAllByRole('option');
    await user.click(options.find((o) => o.textContent?.startsWith('No. 3/')) ?? options[0]!);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Record the initiation' })).toBeVisible();
    expect(db.get('applications', 'app-candidate')?.status).toBe('elected');
    await user.click(screen.getByRole('button', { name: 'Record the initiation' }));
    const initiate = await screen.findByRole('dialog', { name: 'Record the initiation' });
    await user.click(within(initiate).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText("The applicant's personal data was removed from this application."),
    ).toBeVisible();
    expect(db.get('applications', 'app-candidate')?.status).toBe('initiated');
  });

  it('opens the full confidential answers for the national reader', async () => {
    const { user } = renderDetail('app-ivan', 'sysadmin');
    await user.click(
      await screen.findByRole('button', { name: 'Read the full confidential answers' }),
    );
    expect(await screen.findByText('Yes, I do.')).toBeVisible();
  });
});
