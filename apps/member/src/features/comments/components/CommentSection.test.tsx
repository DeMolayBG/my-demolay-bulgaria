import { describe, expect, it } from 'vitest';

import { auditEntries } from '@/data/mock/testing';
import { db } from '@/data/store';
import NewsDetailPage from '@/features/news/pages/NewsDetailPage';
import {
  axeViolations,
  renderWithProviders,
  screen,
  summarizeViolations,
  waitFor,
  within,
} from '@/test';

type Options = Parameters<typeof renderWithProviders>[1];

function renderPost(postId: string, options: Options = {}) {
  return renderWithProviders(<NewsDetailPage />, {
    route: `/news/${postId}`,
    path: '/news/:postId',
    ...options,
  });
}

const HIKE = 'ann-ch1-vitosha-hike';

async function commentsRegion() {
  const heading = await screen.findByRole('heading', { name: 'Comments', level: 2 });
  return heading.closest('section') as HTMLElement;
}

describe('CommentSection on the news detail page', () => {
  it('lists comments oldest first; the hidden one has no text in the DOM for a member', async () => {
    const { container } = renderPost(HIKE);
    const region = await commentsRegion();
    const items = await within(region).findAllByRole('article');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveAccessibleName('Comment by Martin Georgiev');
    expect(within(region).getByText('Hidden by a moderator')).toBeInTheDocument();
    expect(container.textContent).not.toContain('Off-topic remark');
    expect(within(region).getByText(/Bring water and a warm layer/)).toBeInTheDocument();
  });

  it('posts a comment with the notice and counter, and keeps line breaks as text', async () => {
    const { user } = renderPost(HIKE);
    const region = await commentsRegion();
    const box = within(region).getByRole('textbox', { name: 'Your comment' });
    expect(box).toHaveAccessibleDescription(/visible to everyone who can read this post/);
    await user.type(box, 'See you at https://example.org');
    expect(within(region).getByText('30 of 1000')).toBeInTheDocument();
    await user.click(within(region).getByRole('button', { name: 'Post comment' }));
    expect(await within(region).findByText('See you at https://example.org')).toBeInTheDocument();
    expect(within(region).queryByRole('link')).not.toBeInTheDocument();
    expect(box).toHaveValue('');
  });

  it('lets the author delete the own comment, leaving "Deleted"', async () => {
    const { user } = renderPost(HIKE);
    const region = await commentsRegion();
    await user.click(
      await within(region).findByRole('button', {
        name: 'Actions for the comment by Martin Georgiev',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(db.get('comments', 'cmt-hike-1')?.deletedAt).not.toBeNull());
    expect(await within(region).findByText('Deleted')).toBeInTheDocument();
  });

  it('lets the Chairman hide a comment with a reason, audited once', async () => {
    const { user } = renderPost(HIKE, { persona: 'chapter_chairman' });
    const region = await commentsRegion();
    expect(within(region).getByText('Off-topic remark (example).')).toBeInTheDocument();
    await user.click(
      await within(region).findByRole('button', {
        name: 'Actions for the comment by Martin Georgiev',
      }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Hide' }));
    const dialog = await screen.findByRole('dialog', { name: 'Hide this comment' });
    await user.click(within(dialog).getByRole('combobox', { name: /Reason/ }));
    await user.click(await screen.findByRole('option', { name: 'Abuse' }));
    await user.click(within(dialog).getByRole('button', { name: 'Hide' }));
    await waitFor(() => expect(auditEntries('comment.hidden', 'cmt-hike-1')).toHaveLength(1));
  });

  it('offers no hide control to a treasurer', async () => {
    renderPost(HIKE, { persona: 'chapter_treasurer' });
    const region = await commentsRegion();
    await within(region).findAllByRole('article');
    expect(within(region).queryByRole('button', { name: /Actions for the comment/ })).toBeNull();
  });

  it('speaks to a parent with вие in Bulgarian', async () => {
    renderPost(HIKE, { persona: 'parent', lang: 'bg' });
    await screen.findByRole('heading', { name: 'Коментари', level: 2 });
    expect(screen.getByRole('textbox', { name: 'Вашият коментар' })).toBeInTheDocument();
    expect(screen.getByText(/Бъдете уважителни/)).toBeInTheDocument();
  });

  for (const [lang, theme] of [
    ['en', 'light'],
    ['bg', 'dark'],
  ] as const) {
    it(`has no axe violations (${lang}, ${theme})`, async () => {
      const view = renderPost(HIKE, { lang, theme, persona: 'chapter_chairman' });
      await screen.findAllByRole('article');
      expect(summarizeViolations(await axeViolations(view.container))).toEqual([]);
    });
  }
});
