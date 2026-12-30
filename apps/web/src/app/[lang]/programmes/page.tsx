import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';

/** Placeholder of the M5.0 shared commit; M5.4 builds the page. */
export default async function Page({ params }: PageProps<'/[lang]/programmes'>) {
  const t = dictionary(await pageLang(params));
  return <h1>{t.programmes.title}</h1>;
}
