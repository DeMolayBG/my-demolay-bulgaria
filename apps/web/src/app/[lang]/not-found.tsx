'use client';

import { useParams } from 'next/navigation';

import { NotFoundView } from '@web/components/layout/NotFoundView';
import { dictionary } from '@web/i18n';
import { DEFAULT_LANG, isLang } from '@web/lib/routes';

/**
 * For a chapter or news item that does not exist (`notFound()`). An address no page has never gets
 * here: src/proxy.ts answers it. `not-found` receives no params, so the language comes from the address.
 */
export default function NotFound() {
  const { lang } = useParams<{ lang?: string }>();
  const known = lang && isLang(lang) ? lang : DEFAULT_LANG;
  const t = dictionary(known).common;
  return (
    <>
      <title>{`${t.notFound.title} | ${t.siteName}`}</title>
      <NotFoundView lang={known} />
    </>
  );
}
