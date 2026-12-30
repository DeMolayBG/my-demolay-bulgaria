import '@demolay-bg/brand/fonts.css';
import '../globals.css';

import { pageLang } from '@web/lib/pageLang';

/** Every page renders on request: the security policy carries a nonce, and news is never cached. */
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children, params }: LayoutProps<'/[lang]'>) {
  const lang = await pageLang(params);
  return (
    <html lang={lang}>
      <body>{children}</body>
    </html>
  );
}
