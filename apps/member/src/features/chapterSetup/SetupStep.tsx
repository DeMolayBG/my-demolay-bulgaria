import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ErrorState } from '@/components/common/ErrorState';
import { FilterSelect } from '@/components/common/FilterSelect';
import { FormErrorAlert } from '@/components/common/FormFields';
import { FormSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useAnswerChapterSetup, useChapterSetupGaps, useDeferChapterSetup } from '@/data/hooks';
import type { ID } from '@/domain';
import { findGaps } from '@/domain/rules/chapterSetup';
import { SETUP_MAX_DEFERRALS, type SetupAnswerInput } from '@/domain/types/chapterSetup';
import { useLocalized } from '@/i18n/public';

import { answerFor, personChoice, SKIP } from './setupModel';

export interface SetupStepProps {
  chapterId: ID;
  onDone: () => void;
  onLater: () => void;
}

/**
 * "About your chapter" (M2e.5): one question per empty office. Answer, skip or ask later (at most
 * three times); nothing blocks sign-in.
 */
export function SetupStep({ chapterId, onDone, onLater }: SetupStepProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const gaps = useChapterSetupGaps(chapterId);
  const answer = useAnswerChapterSetup();
  const defer = useDeferChapterSetup();
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  if (gaps.isError) {
    return (
      <ErrorState
        error={gaps.error}
        onRetry={() => void gaps.refetch()}
        isRetrying={gaps.isRefetching}
        variant="section"
      />
    );
  }
  if (!gaps.data) return <FormSkeleton />;

  const questions = findGaps(gaps.data);
  const deferrals = gaps.data.progress.deferrals;
  const people = gaps.data.people.map((p) => ({
    value: personChoice(p),
    label: p.hasAccount
      ? text(p.displayName)
      : t('chapterSetup.noAccount', { name: text(p.displayName) }),
  }));
  const base = [
    { value: SKIP, label: t('chapterSetup.options.skip') },
    { value: 'vacant', label: t('chapterSetup.options.vacant') },
    { value: 'unknown', label: t('chapterSetup.options.unknown') },
  ];

  const save = async () => {
    const answers = questions
      .map((q) =>
        q.kind === 'office_holder' ? answerFor(q.officeCode, choices[q.officeCode]) : null,
      )
      .filter((a): a is SetupAnswerInput => a !== null);
    if (answers.length === 0) {
      setError(t('chapterSetup.noneChosen'));
      return;
    }
    setError(null);
    try {
      const saved = await answer.mutateAsync({ chapterId, answers });
      toast.success(
        t(
          saved.some((a) => a.status === 'pending')
            ? 'chapterSetup.savedPending'
            : 'chapterSetup.saved',
        ),
      );
      onDone();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  const later = async () => {
    try {
      await defer.mutateAsync(chapterId);
    } finally {
      onLater();
    }
  };

  if (questions.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p>{t('chapterSetup.nothing')}</p>
        <div>
          <Button type="button" onClick={onDone}>
            {t('common.actions.continue')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('chapterSetup.description')}</p>
      <p role="status" className="text-sm text-muted-foreground">
        {t('chapterSetup.count', { count: questions.length })}
      </p>
      <FormErrorAlert message={error ?? undefined} />
      <ul className="flex flex-col gap-4">
        {questions.map((q) =>
          q.kind === 'office_holder' ? (
            <li key={q.officeCode}>
              <FilterSelect
                label={t('chapterSetup.question', { office: t(`offices.names.${q.officeCode}`) })}
                value={choices[q.officeCode] ?? SKIP}
                onValueChange={(value) => setChoices((c) => ({ ...c, [q.officeCode]: value }))}
                options={[...base, ...people]}
                className="w-full sm:max-w-md"
                triggerClassName="w-full"
              />
            </li>
          ) : null,
        )}
      </ul>
      <p className="text-sm text-muted-foreground">
        {deferrals >= SETUP_MAX_DEFERRALS
          ? t('chapterSetup.laterUsed')
          : t('chapterSetup.laterLeft', { count: SETUP_MAX_DEFERRALS - deferrals })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void save()} disabled={answer.isPending}>
          {answer.isPending ? <Spinner aria-hidden="true" /> : null}
          {t('chapterSetup.submit')}
        </Button>
        {deferrals < SETUP_MAX_DEFERRALS ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void later()}
            disabled={defer.isPending}
          >
            {t('chapterSetup.later')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
