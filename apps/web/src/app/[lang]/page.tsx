import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]'>) {
  const lang = await pageLang(params);
  return pageMetadata(lang, '/');
}

/** Placeholder of the M5.0 shared commit; M5.4 builds the page. */
export default async function Page({ params }: PageProps<'/[lang]'>) {
  const t = dictionary(await pageLang(params));
  return <h1>{t.home.title}</h1>;
}
