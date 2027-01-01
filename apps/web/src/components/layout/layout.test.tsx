import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dictionary } from '@web/i18n';
import { href, type Lang, LANGS, WEB_ROUTES } from '@web/lib/routes';
import { axeViolations } from '@web/test/a11y';

import { ErrorView } from './ErrorView';
import { NotFoundView } from './NotFoundView';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import { SkipLink } from './SkipLink';

const location = vi.hoisted(() => ({ pathname: '/bg', search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => location.pathname,
  useSearchParams: () => new URLSearchParams(location.search),
}));

beforeEach(() => {
  location.pathname = '/bg';
  location.search = '';
});

function header(lang: Lang, memberUrl?: string) {
  const t = dictionary(lang);
  return (
    <SiteHeader
      lang={lang}
      siteName={t.common.siteName}
      switchLabel={t.common.switchLanguage}
      nav={t.nav}
      memberUrl={memberUrl}
    />
  );
}

describe.each(LANGS)('the frame in %s', (lang) => {
  const t = dictionary(lang);
  const other: Lang = lang === 'bg' ? 'en' : 'bg';
  const otherName = t.common.switchLanguage;

  it('has no axe violations', async () => {
    const { container } = render(
      <>
        <SkipLink label={t.common.skipToContent} />
        {header(lang, 'https://members.example')}
        <main id="main-content">
          <NotFoundView lang={lang} />
        </main>
        <SiteFooter lang={lang} />
      </>,
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it.each(WEB_ROUTES)('the language switch on %s goes to the same page', (route) => {
    location.pathname = href(lang, route);
    render(header(lang));
    const link = screen.getByRole('link', { name: otherName });
    expect(link).toHaveAttribute('href', href(other, route));
    expect(link).toHaveAttribute('hreflang', other);
    expect(link).toHaveAttribute('lang', other);
  });

  it('keeps the slug and the query in the other language', () => {
    location.pathname = `/${lang}/news/first-post`;
    location.search = 'page=2';
    render(header(lang));
    expect(screen.getByRole('link', { name: otherName })).toHaveAttribute(
      'href',
      `/${other}/news/first-post?page=2`,
    );
  });

  it('lists the pages of the menu, then Join, and marks the current one', () => {
    location.pathname = `/${lang}/about`;
    render(header(lang));
    const [wide] = screen.getAllByRole('navigation', { name: t.nav.label });
    expect(within(wide!).getAllByRole('link')).toHaveLength(6);
    expect(within(wide!).getByRole('link', { name: t.nav.about })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const link of screen.getAllByRole('link', { name: t.nav.join }))
      expect(link).toHaveAttribute('href', `/${lang}/join`);
  });

  it('leaves out every link to the member app until its address is set', () => {
    const { unmount } = render(header(lang));
    expect(screen.queryByRole('link', { name: t.nav.login })).not.toBeInTheDocument();
    unmount();
    render(header(lang, 'https://members.example'));
    for (const link of screen.getAllByRole('link', { name: t.nav.login }))
      expect(link).toHaveAttribute('href', 'https://members.example');
  });

  it('closes the phone menu with Escape and returns to its button', async () => {
    const user = userEvent.setup();
    const { container } = render(header(lang));
    const details = container.querySelector('details')!;
    const button = details.querySelector('summary')!;
    await user.click(button);
    expect(details.open).toBe(true);
    within(details).getByRole('link', { name: t.nav.news }).focus();
    await user.keyboard('{Escape}');
    expect(details.open).toBe(false);
    expect(button).toHaveFocus();
  });

  it('closes the phone menu when focus leaves it, not while it moves inside', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <>
        {header(lang, 'https://members.example')}
        <button type="button">behind</button>
      </>,
    );
    const details = container.querySelector('details')!;
    await user.click(details.querySelector('summary')!);
    const menu = within(details);
    menu.getByRole('link', { name: t.nav.join }).focus();
    await user.tab();
    expect(menu.getByRole('link', { name: t.nav.login })).toHaveFocus();
    expect(details.open).toBe(true);
    await user.tab();
    expect(screen.getByRole('button', { name: 'behind' })).toHaveFocus();
    expect(details.open).toBe(false);
  });

  it('footer: the DI site, parents, donations, privacy, contact and Facebook, and no address', () => {
    const { container } = render(<SiteFooter lang={lang} />);
    expect(screen.getByRole('link', { name: t.footer.international })).toHaveAttribute(
      'href',
      'https://beademolay.org/',
    );
    const links = within(screen.getByRole('navigation', { name: t.footer.label }));
    expect(links.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      ...['/parents', '/donate', '/privacy', '/join'].map((path) => `/${lang}${path}`),
      'https://www.facebook.com/demolaybulgaria/',
    ]);
    expect(container.innerHTML).not.toMatch(/mailto:|[\w.+-]+@[\w-]+\.\w+/);
  });

  it('skip link leads to the content', () => {
    render(<SkipLink label={t.common.skipToContent} />);
    expect(screen.getByRole('link', { name: t.common.skipToContent })).toHaveAttribute(
      'href',
      '#main-content',
    );
  });

  it('404 and error views say what to do', async () => {
    const reset = vi.fn();
    const { unmount } = render(<NotFoundView lang={lang} />);
    expect(screen.getByRole('link', { name: t.common.notFound.home })).toHaveAttribute(
      'href',
      `/${lang}`,
    );
    unmount();
    const { container } = render(<ErrorView lang={lang} reset={reset} />);
    await userEvent.click(screen.getByRole('button', { name: t.common.error.retry }));
    expect(reset).toHaveBeenCalledOnce();
    expect(await axeViolations(container)).toEqual([]);
  });
});
