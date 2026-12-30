import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/join'>) {
  const lang = await pageLang(params);
  return pageMetadata(lang, '/join', { title: dictionary(lang).join.title });
}

/** Placeholder of the M5.0 shared commit; M5.6 builds the page. */
export default async function Page({ params }: PageProps<'/[lang]/join'>) {
  const t = dictionary(await pageLang(params));
  return <h1>{t.join.title}</h1>;
}
