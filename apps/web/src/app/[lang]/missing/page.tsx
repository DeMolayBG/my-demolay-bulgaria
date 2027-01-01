import { NotFoundView } from '@web/components/layout/NotFoundView';
import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';

export async function generateMetadata({ params }: PageProps<'/[lang]/missing'>) {
  return { title: dictionary(await pageLang(params)).common.notFound.title };
}

/**
 * What src/proxy.ts shows, with status 404, for an address no page has. It draws the view itself:
 * `notFound()` leaves the server's HTML empty until the browser's script has run.
 */
export default async function Page({ params }: PageProps<'/[lang]/missing'>) {
  return <NotFoundView lang={await pageLang(params)} />;
}
