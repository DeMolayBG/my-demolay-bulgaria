'use client';

import { useParams } from 'next/navigation';

import { ErrorView } from '@web/components/layout/ErrorView';
import { DEFAULT_LANG, isLang } from '@web/lib/routes';

/** A page that failed to render. The error itself is never shown: it may name internal things. */
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const { lang } = useParams<{ lang?: string }>();
  return <ErrorView lang={lang && isLang(lang) ? lang : DEFAULT_LANG} reset={reset} />;
}
