import { Notice } from '@web/components/blocks/Notice';
import { dictionary } from '@web/i18n';
import type { Lang } from '@web/lib/routes';

/** What a section says when its read failed. The rest of the page is served as usual. */
export function Unavailable({ lang }: { lang: Lang }) {
  return <Notice tone="warning">{dictionary(lang).common.unavailable}</Notice>;
}
