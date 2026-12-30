import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/about'>) {
  const lang = await pageLang(params);
  return pageMetadata(lang, '/about', { title: dictionary(lang).about.title });
}

/** Placeholder of the M5.0 shared commit; M5.4 builds the page. */
export default async function Page({ params }: PageProps<'/[lang]/about'>) {
  const t = dictionary(await pageLang(params));
  return <h1>{t.about.title}</h1>;
}
