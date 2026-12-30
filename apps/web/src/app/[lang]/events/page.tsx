import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/events'>) {
  const lang = await pageLang(params);
  return pageMetadata(lang, '/events', { title: dictionary(lang).events.title });
}

/** Placeholder of the M5.0 shared commit; M5.5 builds the page. */
export default async function Page({ params }: PageProps<'/[lang]/events'>) {
  const t = dictionary(await pageLang(params));
  return <h1>{t.events.title}</h1>;
}
