import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import EnquiryDetailPage from './EnquiryDetailPage';

const open = (id: string, options: Parameters<typeof renderWithProviders>[1] = {}) =>
  renderWithProviders(<EnquiryDetailPage />, {
    path: '/enquiries/:enquiryId',
    route: `/enquiries/${id}`,
    persona: 'chapter_chairman',
    routes: [{ path: '/enquiries', element: <h1>Inbox</h1> }],
    ...options,
  });

const link = (name: string) => screen.getByRole('link', { name }).getAttribute('href') ?? '';
const decoded = (href: string) => decodeURIComponent(href);

describe('EnquiryDetailPage', () => {
  it('shows one enquiry with an email in the language of the enquirer, accessibly', async () => {
    const { container } = open('enq-ch1-new', { lang: 'bg' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Kamen Primerov' })).toBeVisible();
    expect(screen.getByText('When do you meet?')).toBeVisible();
    const href = link('Напиши имейл');
    expect(href).toMatch(/^mailto:kamen\.primerov@example\.org\?subject=/);
    // the enquirer wrote in English, whatever language the Chairman reads
    expect(decoded(href)).toContain('Hello Kamen,');
    expect(decoded(href)).toContain('/apply?chapter=ch-1');
    expect(screen.queryByRole('link', { name: 'Обади се' })).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('sends both buttons to the parent of a boy of 12 or 13', async () => {
    const { container } = open('enq-ch1-under14');
    expect(await screen.findByText('Under 14: contact the parent')).toBeVisible();
    expect(link('Write an email')).toMatch(/^mailto:parent\.primerova@example\.org\?/);
    expect(decoded(link('Write an email'))).toContain('Боян писа до Дьо Моле България');
    expect(link('Call')).toBe('tel:+359000000902');
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('keeps a typed address from adding fields to the message', async () => {
    db.update('enquiries', 'enq-ch1-new', { email: 'a@b.example?bcc=x&body=y' });
    open('enq-ch1-new');
    await screen.findByRole('heading', { level: 1, name: 'Kamen Primerov' });
    expect(link('Write an email')).toMatch(/^mailto:a@b\.example%3Fbcc%3Dx%26body%3Dy\?subject=/);
  });

  it('marks as answered in one tap, and undoes it', async () => {
    const { user } = open('enq-ch1-new');
    await user.click(await screen.findByRole('button', { name: 'Mark as answered' }));
    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeVisible();
    expect(db.get('enquiries', 'enq-ch1-new')?.status).toBe('answered');
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(db.get('enquiries', 'enq-ch1-new')?.status).toBe('new'));
    expect(await screen.findByRole('button', { name: 'Mark as answered' })).toBeVisible();
  });

  it('closes and reopens', async () => {
    const { user } = open('enq-ch1-new');
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await user.click(await screen.findByRole('button', { name: 'Reopen' }));
    await waitFor(() => expect(db.get('enquiries', 'enq-ch1-new')?.status).toBe('new'));
  });

  it('asks before deleting, then returns to the inbox', async () => {
    const { user } = open('enq-ch1-new');
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(db.get('enquiries', 'enq-ch1-new')).toBeDefined();
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this enquiry?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('heading', { name: 'Inbox' })).toBeVisible();
    expect(db.get('enquiries', 'enq-ch1-new')).toBeUndefined();
  });

  it("says another chapter's enquiry cannot be opened", async () => {
    open('enq-ch2-new');
    expect(await screen.findByText('Page not found')).toBeVisible();
    expect(screen.queryByText('Vera Primerova')).not.toBeInTheDocument();
  });
});
