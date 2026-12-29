import { describe, expect, it } from 'vitest';

import type { DemoPersonaId } from '@/domain';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

import ParentsPage from './ParentsPage';

function renderParents(persona: DemoPersonaId, route = '/parents', lang: 'en' | 'bg' = 'en') {
  return renderWithProviders(<ParentsPage />, { route, path: '/parents', persona, lang });
}

describe('ParentsPage (M2g.9)', () => {
  it('shows a member the published feed and no post form or queue (axe clean)', async () => {
    const view = renderParents('active_member');
    expect(await screen.findByRole('heading', { name: 'Posts from parents' })).toBeInTheDocument();
    expect(await screen.findByText('Car pooling to chapter meetings')).toBeInTheDocument();
    expect(screen.queryByText('A reading list for the holidays')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'To review' })).toBeNull();
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
  });

  it('lets a parent write a post and find it waiting in My posts', async () => {
    const { user } = renderParents('parent');
    await user.click(await screen.findByRole('button', { name: 'New post' }));
    const dialog = await screen.findByRole('dialog', { name: 'Write a post' });
    await user.type(within(dialog).getByLabelText('Title'), 'Fictional garden day');
    await user.type(within(dialog).getByLabelText('Text'), 'A fictional idea for a garden day.');
    await user.click(within(dialog).getByRole('button', { name: 'Send for review' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('radio', { name: 'My posts' }));
    expect(await screen.findByText('Fictional garden day')).toBeInTheDocument();
    expect(screen.getAllByText('Waiting for review').length).toBeGreaterThan(0);
  });

  it('refuses a short title in the form', async () => {
    const { user } = renderParents('parent', '/parents?new=1');
    const dialog = await screen.findByRole('dialog', { name: 'Write a post' });
    await user.type(within(dialog).getByLabelText('Title'), 'Hi');
    await user.click(within(dialog).getByRole('button', { name: 'Send for review' }));
    expect(
      await within(dialog).findByText('Write a title of 3 to 120 characters.'),
    ).toBeInTheDocument();
  });

  it('shows the system administrator the queue, and rejects with a reason (axe clean in Bulgarian)', async () => {
    const view = renderParents('sysadmin', '/parents?view=review', 'bg');
    expect(await screen.findByRole('heading', { name: 'Чакат преглед' })).toBeInTheDocument();
    expect(await screen.findByText('A reading list for the holidays')).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
    const user = view.user;
    await user.click(screen.getAllByRole('button', { name: 'Откажи' })[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Откажи тази публикация' });
    await user.type(within(dialog).getByLabelText('Причина'), 'Fictional reason.');
    await user.click(within(dialog).getByRole('button', { name: 'Откажи' }));
    await waitFor(() =>
      expect(screen.queryByText('A reading list for the holidays')).not.toBeInTheDocument(),
    );
  });

  it('shows the parents files tab to everyone, and Add a file to parents only', async () => {
    const view = renderParents('active_member', '/parents?view=library');
    expect(await screen.findByRole('heading', { name: 'Files for parents' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a file' })).toBeNull();
    view.unmount();
    renderParents('parent', '/parents?view=library');
    expect(await screen.findByRole('button', { name: 'Add a file' })).toBeInTheDocument();
  });

  it('opens a post with its comments from the feed and lets a member comment (axe clean)', async () => {
    const view = renderParents('active_member');
    const { user } = view;
    await user.click(
      await screen.findByRole('link', { name: 'Comments on “Car pooling to chapter meetings”' }),
    );
    expect(await screen.findByRole('heading', { name: 'Comments' })).toBeInTheDocument();
    expect(await screen.findByText('Count me in for Tuesdays and Thursdays.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your comment'), 'A fictional reply.');
    await user.click(screen.getByRole('button', { name: 'Post comment' }));
    expect(await screen.findByText('A fictional reply.')).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
  });

  it('speaks to a parent with “вие” in the comment form', async () => {
    renderParents('parent', '/parents?post=pp-1', 'bg');
    expect(await screen.findByLabelText('Вашият коментар')).toBeInTheDocument();
  });

  it('shows no comment section on a post that is not published', async () => {
    renderParents('sysadmin', '/parents?post=pp-7');
    expect(await screen.findByText('A reading list for the holidays')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Comments' })).toBeNull();
  });

  it('lets a parent turn off a child’s phone notifications (axe clean in Bulgarian)', async () => {
    const view = renderParents('parent', '/parents?view=children', 'bg');
    const { user } = view;
    expect(
      await screen.findByRole('heading', { name: 'Известия на телефона за вашите деца' }),
    ).toBeInTheDocument();
    const group = await screen.findByRole('group', { name: /Известия на телефона за / });
    await user.click(
      within(group).getByRole('checkbox', { name: /Без известия на телефона за Събития/ }),
    );
    await user.click(within(group).getByRole('button', { name: 'Запазете' }));
    expect(await screen.findByText(/Последна промяна/)).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
  });

  it('offers Your children to parents only', async () => {
    renderParents('active_member', '/parents?view=children');
    expect(await screen.findByRole('heading', { name: 'Posts from parents' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Your children' })).toBeNull();
  });
});
