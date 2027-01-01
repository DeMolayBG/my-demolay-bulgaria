import { notFound } from 'next/navigation';

import { isLang, type Lang } from './routes';

/** The page's language from its address; an unknown one is a 404. */
export async function pageLang(params: Promise<{ lang: string }>): Promise<Lang> {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return lang;
}
