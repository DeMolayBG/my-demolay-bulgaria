import { FileTextIcon, UploadIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { useCan, usePolicy, useSubject } from '@/auth';
import { Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useResources } from '@/data/hooks';
import { LIBRARY_BYLAWS_CATEGORY, type ID } from '@/domain';
import { useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

/**
 * The chapter's by-laws on My Chapter (hardening 2026-12-29, M2e.5 "Chapter detail gaps"): the by-laws the
 * library holds for this chapter, a link to them in the library, and, for the people who answer "About your
 * chapter" in their own chapter, the way to send a new copy for review (the M2g.5 submission flow).
 */
export function ChapterBylawsCard({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const { pick } = useLocalized();
  const policy = usePolicy();
  const subject = useSubject();
  const mayUpload =
    useCan('chapter.setup.answer', { chapterId }) &&
    subject?.homeChapterId === chapterId &&
    policy.canSubmitResource();
  const bylaws = useResources({ category: LIBRARY_BYLAWS_CATEGORY, chapterId });
  const items = bylaws.data ?? [];
  if (bylaws.isPending || bylaws.isError || (items.length === 0 && !mayUpload)) return null;
  return (
    <Section title={t('chapter.bylaws.title')} description={t('chapter.bylaws.description')}>
      {items.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-2 text-sm">
              <FileTextIcon aria-hidden="true" className="size-4 shrink-0" />
              <span>{pick(item.translations).value?.title ?? item.fileName}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t('chapter.bylaws.empty')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {items.length > 0 ? (
          <Button asChild variant="outline">
            <Link to={paths.resources({ category: LIBRARY_BYLAWS_CATEGORY, scope: 'chapter' })}>
              {t('chapter.bylaws.open')}
            </Link>
          </Button>
        ) : null}
        {mayUpload ? (
          <Button asChild>
            <Link
              to={paths.resources({ view: 'mine', new: '1', category: LIBRARY_BYLAWS_CATEGORY })}
            >
              <UploadIcon aria-hidden="true" />
              {t('chapter.bylaws.upload')}
            </Link>
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
