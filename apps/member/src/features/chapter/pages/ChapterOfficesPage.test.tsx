import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import type { DemoPersonaId } from '@/domain';
import { axeViolations, renderWithProviders, screen, summarizeViolations, within } from '@/test';

import ChapterOfficesPage from './ChapterOfficesPage';

function renderOffices(
  persona: DemoPersonaId,
  route = '/chapter/offices',
  lang: 'en' | 'bg' = 'en',
) {
  return renderWithProviders(<ChapterOfficesPage />, {
    route,
    path: '/chapter/offices',
    persona,
    lang,
  });
}

async function table() {
  return screen.findByRole('table', { name: /Offices of the chapter|Длъжности в обителта/ });
}

describe('ChapterOfficesPage', () => {
  it('shows a member titles and holders only, with no actions', async () => {
    const { container } = renderOffices('active_member');
    const offices = await table();
    expect(within(offices).getAllByText('Master Councillor').length).toBeGreaterThan(0);
    expect(await screen.findByText(/of 24 offices filled/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Record / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^History of/ })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/@|\+359/);
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows the page title and description once (the page header, not the panel again)', async () => {
    renderOffices('active_member');
    await table();
    expect(screen.getAllByText('Chapter officers', { selector: 'h1, h2, h3' })).toHaveLength(1);
    expect(screen.getAllByText(/Who holds each office of the chapter/)).toHaveLength(1);
  });

  it('denies a parent', async () => {
    renderOffices('parent');
    expect(await screen.findByRole('heading', { level: 1 })).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lets the Chairman record a Treasurer from approved minutes, and every chapter office', async () => {
    const { user } = renderOffices('chapter_chairman');
    await table();
    // owner, 2026-12-28: the Chairman and the MC record every chapter office, not their own
    expect(await screen.findByRole('button', { name: 'Record Master Councillor' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Record Sentinel' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Record Chapter Chairman' }),
    ).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Record Treasurer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record Treasurer' });
    await user.click(within(dialog).getByRole('combobox', { name: /^Minutes/ }));
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(3);
    await user.click(options[0]!);
    await user.click(await within(dialog).findByRole('combobox', { name: /^Person named/ }));
    await user.click(await screen.findByRole('option', { name: /Yordan|Hristov/ }));
    expect(await within(dialog).findByText('You may record this office.')).toBeVisible();
    expect(summarizeViolations(await axeViolations(dialog))).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Record officer' }));
    expect(await screen.findByText('Officer recorded.')).toBeVisible();
    expect(
      db.find(
        'officeTerms',
        (t) => t.chapterId === 'ch-1' && t.officeCode === 'treasurer' && t.closedOn === null,
      )[0]?.userId,
    ).toBe('u-s04');
  });

  it('shows the Chairman the 317.9 warning with Approve excuse, and the history', async () => {
    const { user } = renderOffices('chapter_chairman');
    await table();
    expect(
      await screen.findByText('Three meetings missed without an approved excuse'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Approve excuse' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve the excuse' });
    await user.click(await within(dialog).findByRole('button', { name: 'Approve excuse' }));
    expect(await screen.findByText('Excuse approved.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'History of Scribe' }));
    expect(await screen.findByRole('dialog', { name: 'History of Scribe' })).toBeVisible();
  });

  it('gives the Scribe Record for every chapter office, not the Chairman (owner, 2026-12-28)', async () => {
    renderOffices('chapter_secretary');
    await table();
    expect(await screen.findByRole('button', { name: 'Record Master Councillor' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Record Sentinel' })).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Record Chapter Chairman' }),
    ).not.toBeInTheDocument();
  });

  it('ends an office with a reason', async () => {
    const { user } = renderOffices('chapter_chairman');
    await table();
    await user.click(await screen.findByRole('button', { name: 'End Scribe' }));
    const dialog = await screen.findByRole('dialog', { name: 'End Scribe' });
    await user.click(within(dialog).getByRole('button', { name: 'End office' }));
    expect(await screen.findByText('Office ended.')).toBeVisible();
  });

  it('renders in Bulgarian with the owner titles, axe clean', async () => {
    const { container } = renderOffices('chapter_chairman', '/chapter/offices', 'bg');
    const offices = await table();
    expect(within(offices).getAllByText('Главен Съветник').length).toBeGreaterThan(0);
    expect(within(offices).getAllByText('Секретар').length).toBeGreaterThan(0);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Офицери на обителта' }),
    ).toBeVisible();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('shows the national office to the sysadmin with Record', async () => {
    renderOffices('sysadmin');
    await table();
    expect(await screen.findByRole('heading', { name: 'National office' })).toBeVisible();
    expect(
      await screen.findByRole('button', { name: 'Record National Master Councillor' }),
    ).toBeVisible();
  });
});
