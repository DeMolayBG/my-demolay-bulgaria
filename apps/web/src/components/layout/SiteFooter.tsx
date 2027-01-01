import { SevenBars } from '@web/components/blocks/SevenBars';
import { dictionary } from '@web/i18n';
import { href, type Lang } from '@web/lib/routes';
import { DI_SITE_URL, FACEBOOK_URL } from '@web/lib/seo';

import { LogoPlate } from './Brand';

/** No email address anywhere (DECISIONS 2026-09-22): "Contact" leads to the enquiry form. */
export function SiteFooter({ lang }: { lang: Lang }) {
  const t = dictionary(lang);
  const links = [
    [href(lang, '/parents'), t.footer.parents],
    [href(lang, '/donate'), t.footer.donate],
    [href(lang, '/privacy'), t.footer.privacy],
    [href(lang, '/join'), t.footer.contact],
    [FACEBOOK_URL, t.footer.facebook],
  ] as const;
  return (
    <footer className="bg-brand-oxford-shade text-white [&_:focus-visible]:outline-gold">
      <div className="mx-auto flex max-w-[72rem] flex-col gap-8 px-4 py-12 sm:px-6 md:flex-row md:items-end md:justify-between">
        <div>
          <a href={DI_SITE_URL} rel="noreferrer" className="inline-block rounded-md">
            <LogoPlate alt={t.footer.international} className="w-44" />
          </a>
          <p className="mt-5 font-heading text-2xl font-bold">{t.common.siteName}</p>
          <p className="mt-1 text-white/85">{t.footer.tagline}</p>
          <SevenBars className="mt-5" />
        </div>
        <nav aria-label={t.footer.label}>
          <ul className="grid grid-cols-2 gap-x-10 gap-y-1">
            {links.map(([address, label]) => (
              <li key={address}>
                <a
                  href={address}
                  rel={address === FACEBOOK_URL ? 'noreferrer' : undefined}
                  className="inline-flex min-h-11 items-center underline-offset-4 hover:underline hover:decoration-gold hover:decoration-2"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
