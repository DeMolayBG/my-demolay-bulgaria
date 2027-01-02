import '@demolay-bg/brand/fonts.css';
import '../globals.css';

import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import type { Metadata, Viewport } from 'next';

import { SiteFooter } from '@web/components/layout/SiteFooter';
import { SiteHeader } from '@web/components/layout/SiteHeader';
import { SkipLink } from '@web/components/layout/SkipLink';
import { dictionary } from '@web/i18n';
import { webEnv } from '@web/lib/env';
import { DEFAULT_LANG, isLang, type Lang } from '@web/lib/routes';
import { organizationData, siteMetadata } from '@web/lib/seo';

/** Every page renders on request: the security policy carries a nonce, and news is never cached. */
export const dynamic = 'force-dynamic';

export const viewport: Viewport = { themeColor: '#1b365f' };

/**
 * An unknown language is not refused here: a root layout has nothing above it to draw the 404. The
 * frame is drawn in Bulgarian and the page's `pageLang` answers 404 inside it.
 */
async function frameLang(params: Promise<{ lang: string }>): Promise<Lang> {
  const { lang } = await params;
  return isLang(lang) ? lang : DEFAULT_LANG;
}

export async function generateMetadata({ params }: LayoutProps<'/[lang]'>): Promise<Metadata> {
  return siteMetadata(await frameLang(params));
}

export default async function RootLayout({ children, params }: LayoutProps<'/[lang]'>) {
  const lang = await frameLang(params);
  const t = dictionary(lang);
  const { NEXT_PUBLIC_MEMBER_URL: memberUrl, VERCEL: onVercel } = webEnv();
  return (
    <html lang={lang}>
      <body className="flex flex-col">
        <SkipLink label={t.common.skipToContent} />
        <SiteHeader
          lang={lang}
          siteName={t.common.siteName}
          switchLabel={t.common.switchLanguage}
          nav={t.nav}
          memberUrl={memberUrl}
        />
        <main id="main-content" tabIndex={-1} className="flex flex-1 flex-col outline-none">
          {children}
        </main>
        <SiteFooter lang={lang} />
        {/* A data block, not a script: the browser never runs it. `<` is escaped by React. */}
        <script type="application/ld+json">{JSON.stringify(organizationData(lang))}</script>
        {onVercel && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </body>
    </html>
  );
}
