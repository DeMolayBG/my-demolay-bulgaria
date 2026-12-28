import { CheckIcon, XIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useChapterSetupGaps, useReviewChapterSetup } from '@/data/hooks';
import type { ID } from '@/domain';
import { useLocalized } from '@/i18n/public';

/** Pending "About your chapter" answers for the Chairman (or an admin when there is none). */
export function ReviewPanel({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const gaps = useChapterSetupGaps(chapterId);
  const review = useReviewChapterSetup();
  if (!gaps.data?.canReview) return null;
  const pending = gaps.data.pending;

  const decide = async (answerId: ID, decision: 'apply' | 'reject') => {
    try {
      await review.mutateAsync({ answerId, decision });
      toast.success(
        t(decision === 'apply' ? 'chapterSetup.review.applied' : 'chapterSetup.review.rejected'),
      );
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <Section
      title={t('chapterSetup.review.title')}
      description={t('chapterSetup.review.description')}
    >
      {pending.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('chapterSetup.review.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {pending.map((a) => {
            const office = a.officeCode ? t(`offices.names.${a.officeCode}`) : '';
            return (
              <li
                key={a.id}
                className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">
                    {t('chapterSetup.review.answer', {
                      office,
                      name: a.person
                        ? text(a.person.displayName)
                        : t(`chapterSetup.options.${a.answer === 'person' ? 'unknown' : a.answer}`),
                    })}
                  </span>
                  {a.answeredBy ? (
                    <span className="text-sm text-muted-foreground">
                      {t('chapterSetup.review.answeredBy', {
                        name: text(a.answeredBy.displayName),
                      })}
                    </span>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    aria-label={t('chapterSetup.review.applyLabel', { office })}
                    disabled={review.isPending}
                    onClick={() => void decide(a.id, 'apply')}
                  >
                    <CheckIcon aria-hidden="true" />
                    {t('chapterSetup.review.apply')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={t('chapterSetup.review.rejectLabel', { office })}
                    disabled={review.isPending}
                    onClick={() => void decide(a.id, 'reject')}
                  >
                    <XIcon aria-hidden="true" />
                    {t('chapterSetup.review.reject')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
