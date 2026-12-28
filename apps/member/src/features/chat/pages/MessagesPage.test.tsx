import { describe, expect, it } from 'vitest';

import { auditEntries } from '@/data/mock/testing';
import { db } from '@/data/store';
import {
  axeViolations,
  renderWithProviders,
  type RenderWithProvidersOptions,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import MessagesPage from './MessagesPage';

const DIRECT = 'conv-direct-member-advisor';
const SOFIA_GROUP = 'conv-group-ch-1';
const HIDDEN_BODY = 'Обидна забележка (пример).';

function renderPage(options: RenderWithProvidersOptions = {}) {
  const { route = '/messages', ...rest } = options;
  return renderWithProviders(<MessagesPage />, { route, path: '/messages', ...rest });
}

describe('MessagesPage', () => {
  it('lists direct conversations and groups with an unread count in text', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Conversations' });
    const direct = within(list).getByRole('button', { name: /Hristo Dimitrov/ });
    expect(within(direct).getByText('1 unread')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /Chapter: Sveta Sofia/ })).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /All DeMolay Bulgaria/ })).toBeInTheDocument();
    // The notice was accepted in the seed, so it does not open.
    expect(screen.queryByRole('dialog', { name: 'Safe messaging' })).not.toBeInTheDocument();
  });

  it('filters people and groups through the URL', async () => {
    const { user } = renderPage();
    await screen.findByRole('list', { name: 'Conversations' });
    await user.click(screen.getByRole('radio', { name: 'Groups' }));
    const list = screen.getByRole('list', { name: 'Conversations' });
    expect(within(list).queryByRole('button', { name: /Hristo Dimitrov/ })).not.toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /Chapter: Sveta Sofia/ })).toBeInTheDocument();
  });

  it('opens a direct thread with the Report button and sends a message', async () => {
    const { user } = renderPage({ route: `/messages?c=${DIRECT}` });
    const thread = await screen.findByRole('region', { name: 'Hristo Dimitrov' });
    expect(
      within(thread).getByRole('button', { name: 'Report the conversation with Hristo Dimitrov' }),
    ).toBeInTheDocument();
    expect(within(thread).queryByRole('button', { name: /Actions for the message/ })).toBeNull();
    const messages = within(thread).getByRole('list', { name: 'Messages' });
    const before = within(messages).getAllByRole('listitem').length;

    await user.type(within(thread).getByRole('textbox', { name: 'Your message' }), 'See you then');
    await user.click(within(thread).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(within(messages).getAllByRole('listitem')).toHaveLength(before + 1));
    expect(within(messages).getByText('See you then')).toBeInTheDocument();
    expect(auditEntries('chat.conversation_reported')).toHaveLength(0);
  });

  it('reports a conversation: one audit entry, the reported notice and the offer to block', async () => {
    const { user } = renderPage({ route: `/messages?c=${DIRECT}` });
    const thread = await screen.findByRole('region', { name: 'Hristo Dimitrov' });
    await user.click(within(thread).getByRole('button', { name: /Report the conversation/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Report this conversation' });
    expect(within(dialog).getByText(/may read this conversation/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: /Reason/ }));
    await user.click(await screen.findByRole('option', { name: 'Harassment or bullying' }));
    await user.click(within(dialog).getByRole('button', { name: 'Report' }));
    expect(await within(thread).findByText(/Reported. Thank you./)).toBeInTheDocument();
    expect(auditEntries('chat.conversation_reported')).toHaveLength(1);
    expect(JSON.stringify(auditEntries('chat.conversation_reported'))).not.toContain('Разбира се');
  });

  it('blocks a person: the composer is disabled and Unblock is offered', async () => {
    const { user } = renderPage({ route: `/messages?c=${DIRECT}` });
    const thread = await screen.findByRole('region', { name: 'Hristo Dimitrov' });
    await user.click(within(thread).getByRole('button', { name: 'Block' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/is not told/)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Block' }));
    expect((await within(thread).findAllByText(/You blocked this person/)).length).toBeGreaterThan(
      0,
    );
    expect(within(thread).getByRole('textbox', { name: 'Your message' })).toBeDisabled();
    await user.click(within(thread).getByRole('button', { name: 'Unblock' }));
    await waitFor(() =>
      expect(within(thread).getByRole('textbox', { name: 'Your message' })).toBeEnabled(),
    );
  });

  it('never puts a hidden message body in the DOM for a member, and offers no moderation', async () => {
    const { user, container } = renderPage({ route: `/messages?c=${SOFIA_GROUP}` });
    const thread = await screen.findByRole('region', { name: /Chapter: Sveta Sofia/ });
    expect(within(thread).getAllByText('Hidden by a moderator').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain(HIDDEN_BODY);
    const menus = within(thread).getAllByRole('button', { name: /Actions for the message/ });
    await user.click(menus[0] as HTMLElement);
    expect(await screen.findByRole('menuitem', { name: 'Report this message' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Hide' })).not.toBeInTheDocument();
  });

  it('lets the Chairman see and hide messages in the own group (audited)', async () => {
    const { user } = renderPage({
      route: `/messages?c=${SOFIA_GROUP}`,
      persona: 'chapter_chairman',
    });
    const thread = await screen.findByRole('region', { name: /Chapter: Sveta Sofia/ });
    expect(within(thread).getByText(HIDDEN_BODY)).toBeInTheDocument();
    const menu = within(thread).getByRole('button', {
      name: 'Actions for the message from Martin Georgiev',
    });
    await user.click(menu);
    await user.click(await screen.findByRole('menuitem', { name: 'Hide' }));
    const dialog = await screen.findByRole('dialog', { name: 'Hide this message' });
    await user.click(within(dialog).getByRole('combobox', { name: /Reason/ }));
    await user.click(await screen.findByRole('option', { name: 'Spam or advertising' }));
    await user.click(within(dialog).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(auditEntries('chat.message_hidden')).toHaveLength(1));
  });

  it('shows the members of a group and lets the Chairman mute one', async () => {
    const { user } = renderPage({
      route: `/messages?c=${SOFIA_GROUP}`,
      persona: 'chapter_chairman',
    });
    const thread = await screen.findByRole('region', { name: /Chapter: Sveta Sofia/ });
    await user.click(within(thread).getByRole('button', { name: 'Who is here' }));
    const drawer = await screen.findByRole('dialog', { name: 'Who is here' });
    await user.click(await within(drawer).findByRole('button', { name: 'Mute Martin Georgiev' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mute Martin Georgiev' });
    await user.click(within(dialog).getByRole('combobox', { name: /For how long/ }));
    await user.click(await screen.findByRole('option', { name: '1 day' }));
    await user.click(within(dialog).getByRole('combobox', { name: /Reason/ }));
    await user.click(await screen.findByRole('option', { name: 'Spam or advertising' }));
    await user.click(within(dialog).getByRole('button', { name: 'Mute' }));
    await waitFor(() => expect(auditEntries('chat.member_muted')).toHaveLength(1));
  });

  it('shows the notice on first use and keeps the composer disabled until it is accepted', async () => {
    const { user } = renderPage({ persona: 'parent' });
    const notice = await screen.findByRole('dialog', { name: 'Safe messaging' });
    expect(within(notice).getByText(/only after it has been reported/)).toBeInTheDocument();
    expect(within(notice).getByText(/48 months/)).toBeInTheDocument();
    await user.click(within(notice).getByRole('button', { name: 'I understand' }));
    await waitFor(() => expect(db.get('chatUsers', 'u-parent')?.noticeAckAt).toBeTruthy());
    await waitFor(() => expect(notice).toHaveAttribute('data-state', 'closed'));
  });

  it('gives a parent no groups and a search limited to the child chapter advisors', async () => {
    db.upsert('chatUsers', { id: 'u-parent', noticeAckAt: new Date().toISOString() });
    const { user } = renderPage({ persona: 'parent', route: '/messages?new=1' });
    expect(screen.queryByRole('radio', { name: 'Groups' })).not.toBeInTheDocument();
    const dialog = await screen.findByRole('dialog', { name: 'New message' });
    expect(within(dialog).getByText(/advisors of your child's chapter/)).toBeInTheDocument();
    await user.type(within(dialog).getByRole('searchbox', { name: 'Name' }), 'Martin');
    expect(await within(dialog).findByText(/Nobody found/)).toBeInTheDocument();
    await user.clear(within(dialog).getByRole('searchbox', { name: 'Name' }));
    await user.type(within(dialog).getByRole('searchbox', { name: 'Name' }), 'Hristo');
    await user.click(
      await within(dialog).findByRole('button', { name: 'Write to Hristo Dimitrov' }),
    );
    // The closing dialog still hides the page from the accessibility tree in jsdom.
    expect(
      await screen.findByRole('heading', { name: 'Hristo Dimitrov', hidden: true }),
    ).toBeInTheDocument();
    expect(screen.getByText('No messages yet. Say hello.')).toBeInTheDocument();
  });

  it('is denied when nobody is signed in', async () => {
    renderPage({ persona: null });
    expect(await screen.findByRole('heading', { name: /don't have access/ })).toBeInTheDocument();
  });

  it('renders in Bulgarian', async () => {
    renderPage({ lang: 'bg', route: `/messages?c=${DIRECT}` });
    expect(await screen.findByRole('heading', { level: 1, name: 'Съобщения' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Подай сигнал за разговора/ })).toBeVisible();
  });

  for (const [lang, theme] of [
    ['en', 'light'],
    ['bg', 'light'],
    ['en', 'dark'],
    ['bg', 'dark'],
  ] as const) {
    it(`has no axe violations in ${lang} (${theme}), list and group thread`, async () => {
      const view = renderPage({ lang, theme, route: `/messages?c=${SOFIA_GROUP}` });
      await screen.findByRole('list', { name: lang === 'en' ? 'Messages' : 'Съобщения' });
      expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
    });
  }
});
