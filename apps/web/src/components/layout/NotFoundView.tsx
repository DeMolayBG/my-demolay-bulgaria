import { ActionLink } from '@web/components/blocks/ActionLink';
import { Hero } from '@web/components/blocks/Hero';
import { dictionary } from '@web/i18n';
import { href, type Lang } from '@web/lib/routes';

export function NotFoundView({ lang }: { lang: Lang }) {
  const t = dictionary(lang).common;
  return (
    <Hero
      title={t.notFound.title}
      lead={t.notFound.text}
      actions={<ActionLink href={href(lang, '/')}>{t.notFound.home}</ActionLink>}
    />
  );
}
