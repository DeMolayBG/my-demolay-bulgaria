import { ActionLink, actionClass } from '@web/components/blocks/ActionLink';
import { Hero } from '@web/components/blocks/Hero';
import { dictionary } from '@web/i18n';
import { href, type Lang } from '@web/lib/routes';

export function ErrorView({ lang, reset }: { lang: Lang; reset: () => void }) {
  const t = dictionary(lang).common;
  return (
    <Hero
      title={t.error.title}
      lead={t.error.text}
      actions={
        <>
          <button type="button" onClick={reset} className={actionClass('primary')}>
            {t.error.retry}
          </button>
          <ActionLink href={href(lang, '/')} variant="onDark">
            {t.error.home}
          </ActionLink>
        </>
      }
    />
  );
}
