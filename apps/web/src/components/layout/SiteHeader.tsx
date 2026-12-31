'use client';

import { Menu, X } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { actionClass } from '@web/components/blocks/ActionLink';
import type { Dictionary } from '@web/i18n';
import { cn } from '@web/lib/cn';
import { languagePath } from '@web/lib/languagePath';
import { href, type Lang, type WebRoute } from '@web/lib/routes';

import { LogoPlate } from './Brand';

const MENU = [
  ['/about', 'about'],
  ['/programmes', 'programmes'],
  ['/chapters', 'chapters'],
  ['/news', 'news'],
  ['/events', 'events'],
  ['/charity', 'charity'],
] as const satisfies readonly (readonly [WebRoute, keyof Dictionary['nav']])[];

/*
 * Every link here is a plain `<a>`: a full page load gives each page its own security policy (`/join`
 * allows Turnstile, the others do not) and its own `lang`, and all of it works without JavaScript.
 */
export function SiteHeader({
  lang,
  siteName,
  switchLabel,
  nav,
  memberUrl,
}: {
  lang: Lang;
  siteName: string;
  /** The other language's name, written in that language. */
  switchLabel: string;
  nav: Dictionary['nav'];
  memberUrl?: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const menu = useRef<HTMLDetailsElement>(null);
  const other: Lang = lang === 'bg' ? 'en' : 'bg';

  const current = (route: WebRoute) => {
    const address = href(lang, route);
    if (pathname === address) return 'page' as const;
    return pathname.startsWith(`${address}/`) ? ('true' as const) : undefined;
  };

  useEffect(() => {
    const details = menu.current;
    if (!details) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !details.open) return;
      details.open = false;
      details.querySelector('summary')?.focus();
    };
    // The open menu covers the page, so it closes when focus moves on to something behind it.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (next instanceof Node && !details.contains(next)) details.open = false;
    };
    details.addEventListener('keydown', onKeyDown);
    details.addEventListener('focusout', onFocusOut);
    return () => {
      details.removeEventListener('keydown', onKeyDown);
      details.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  const join = (className?: string) => (
    <a
      href={href(lang, '/join')}
      aria-current={current('/join')}
      className={cn(actionClass('primary'), className)}
    >
      {nav.join}
    </a>
  );

  const login = (className: string) =>
    memberUrl ? (
      <a href={memberUrl} className={className}>
        {nav.login}
      </a>
    ) : null;

  const quiet =
    'inline-flex min-h-11 items-center px-2 text-sm font-bold text-white underline-offset-8 hover:underline hover:decoration-gold hover:decoration-2';

  return (
    <header className="sticky top-0 z-40 bg-brand-oxford-shade/[0.97] text-white [&_:focus-visible]:outline-gold">
      <div className="mx-auto flex h-[4.375rem] max-w-[80rem] items-center gap-2 px-4 sm:px-6">
        <a
          href={href(lang, '/')}
          aria-current={current('/')}
          className="mr-auto flex min-h-11 items-center gap-2 sm:gap-3"
        >
          <LogoPlate alt="DeMolay International" className="w-20 sm:w-[7.5rem]" />
          <span className="max-w-[5.5rem] text-[0.8rem] leading-tight font-bold max-[359px]:sr-only sm:max-w-[6.5rem] sm:text-sm">
            {siteName}
          </span>
        </a>

        <nav aria-label={nav.label} className="hidden min-[75rem]:block">
          <ul className="flex items-center gap-1">
            {MENU.map(([route, key]) => (
              <li key={route}>
                <a
                  href={href(lang, route)}
                  aria-current={current(route)}
                  className={cn(
                    quiet,
                    'border-y-2 border-transparent aria-[current]:border-b-gold',
                  )}
                >
                  {nav[key]}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <a
          href={languagePath(pathname, other, search)}
          hrefLang={other}
          lang={other}
          className={cn(quiet, 'justify-center')}
        >
          {switchLabel}
        </a>
        {join('hidden min-[75rem]:inline-flex')}
        {login(cn(quiet, 'hidden min-[75rem]:inline-flex'))}

        {/* `details` opens without JavaScript; the script only closes it. */}
        <details ref={menu} className="group min-[75rem]:hidden">
          <summary className="flex size-11 cursor-pointer list-none items-center justify-center rounded-md border border-white/40 [&::-webkit-details-marker]:hidden">
            <Menu aria-hidden className="size-6 group-open:hidden" />
            <X aria-hidden className="hidden size-6 group-open:block" />
            <span className="sr-only">{nav.menu}</span>
          </summary>
          <nav
            aria-label={nav.label}
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-4.375rem)] overflow-y-auto border-t border-white/20 bg-brand-oxford-shade px-4 pt-2 pb-6 sm:px-6"
          >
            <ul>
              {MENU.map(([route, key]) => (
                <li key={route} className="border-b border-white/15">
                  <a
                    href={href(lang, route)}
                    aria-current={current(route)}
                    className="flex min-h-12 items-center border-l-4 border-transparent pl-3 text-lg aria-[current]:border-gold"
                  >
                    {nav[key]}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col gap-3">
              {join('w-full')}
              {login(cn(actionClass('onDark'), 'w-full'))}
            </div>
          </nav>
        </details>
      </div>
    </header>
  );
}
