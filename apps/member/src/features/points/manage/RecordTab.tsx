import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { EmptyState, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAwardDiscretion, usePointsSuggestions, useRecordPoints } from '@/data/hooks';
import type { PointsActivityCode, PointsConsole, PointsSuggestion } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { dayOffset } from '../lib/dates';
import { ActivityField, BrotherField, DateField, PointsField, ReasonField } from './fields';
import { useSubmitState } from './useSubmitState';

/**
 * The record tab (M2k.4): suggestions to start from, the record form of the four, and the MC's discretion (1 to 30).
 * Nobody records for himself; the server refuses with the reason.
 */
export function RecordTab({ console }: { console: PointsConsole }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<PointsSuggestion | null>(null);
  return (
    <div className="flex flex-col gap-8">
      <Suggestions chapterId={console.chapterId} onUse={setDraft} />
      <RecordForm
        key={draft ? `${draft.refId}-${draft.subjectId ?? ''}` : 'blank'}
        console={console}
        draft={draft}
      />
      {console.capacities.includes('mc') ? (
        <Section
          title={t('points.discretion.title')}
          description={t('points.discretion.description')}
        >
          <DiscretionForm console={console} />
        </Section>
      ) : null}
    </div>
  );
}

function Suggestions({
  chapterId,
  onUse,
}: {
  chapterId: string;
  onUse: (s: PointsSuggestion) => void;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const suggestions = usePointsSuggestions(chapterId);
  return (
    <Section title={t('points.suggestions.title')}>
      {!suggestions.data || suggestions.data.length === 0 ? (
        <EmptyState variant="compact" title={t('points.suggestions.empty')} />
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {suggestions.data.map((s) => (
            <li
              key={`${s.kind}-${s.refId}-${s.subjectId ?? ''}`}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <div className="flex flex-col">
                <span className="font-medium">{text(s.title)}</span>
                <span className="text-sm text-muted-foreground">
                  {[
                    t(`points.suggestions.kinds.${s.kind}`),
                    s.displayName ? text(s.displayName) : null,
                    fmt.date(`${s.activityDate}T12:00:00Z`),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              {s.kind !== 'no_sheet' ? (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={t('points.suggestions.useFor', { title: text(s.title) })}
                  onClick={() => onUse(s)}
                >
                  {t('points.suggestions.use')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function RecordForm({
  console,
  draft,
}: {
  console: PointsConsole;
  draft: PointsSuggestion | null;
}) {
  const { t } = useTranslation();
  const record = useRecordPoints();
  const submit = useSubmitState();
  const [subjectId, setSubject] = useState(draft?.subjectId ?? '');
  const [code, setCode] = useState<PointsActivityCode | ''>(draft?.categoryCode ?? '');
  const [date, setDate] = useState(draft?.activityDate ?? dayOffset(0));
  const [reason, setReason] = useState('');
  return (
    <Section title={t('points.record.title')} description={t('points.record.description')}>
      <form
        className="flex max-w-xl flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!subjectId || !code || !date || !reason.trim()) {
            submit.setError(t('points.form.required'));
            return;
          }
          void submit
            .run(() =>
              record.mutateAsync({ subjectId, categoryCode: code, activityDate: date, reason }),
            )
            .then((ok) => {
              if (!ok) return;
              toast.success(t('points.record.done'));
              setReason('');
            });
        }}
      >
        {submit.alert}
        <BrotherField brothers={console.brothers} value={subjectId} onChange={setSubject} />
        <ActivityField value={code} onChange={setCode} />
        <DateField value={date} onChange={setDate} />
        <ReasonField value={reason} onChange={setReason} />
        <div>
          <Button type="submit" disabled={submit.busy}>
            {submit.busy ? <Spinner aria-hidden="true" /> : null}
            {t('points.record.submit')}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function DiscretionForm({ console }: { console: PointsConsole }) {
  const { t } = useTranslation();
  const award = useAwardDiscretion();
  const submit = useSubmitState();
  const [subjectId, setSubject] = useState('');
  const [points, setPoints] = useState('');
  const [date, setDate] = useState(dayOffset(0));
  const [reason, setReason] = useState('');
  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!subjectId || !points || !date || !reason.trim()) {
          submit.setError(t('points.form.required'));
          return;
        }
        void submit
          .run(() =>
            award.mutateAsync({ subjectId, points: Number(points), activityDate: date, reason }),
          )
          .then((ok) => {
            if (!ok) return;
            toast.success(t('points.discretion.done'));
            setReason('');
            setPoints('');
          });
      }}
    >
      {submit.alert}
      <BrotherField brothers={console.brothers} value={subjectId} onChange={setSubject} />
      <PointsField value={points} max={30} onChange={setPoints} />
      <DateField value={date} onChange={setDate} />
      <ReasonField value={reason} onChange={setReason} />
      <div>
        <Button type="submit" disabled={submit.busy}>
          {t('points.discretion.submit')}
        </Button>
      </div>
    </form>
  );
}
