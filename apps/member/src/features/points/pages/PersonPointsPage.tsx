import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';

import { useSubject } from '@/auth';
import {
  DetailSkeleton,
  ErrorState,
  PageHeader,
  PageStack,
  Section,
  SectionCard,
} from '@/components/common';
import { Label } from '@/components/ui/label';
import { usePersonPoints, usePointsStatus } from '@/data/hooks';
import type { ID, PointsEntry } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { CycleBar } from '../components/CycleBar';
import { EntryHistory } from '../components/EntryHistory';
import { PointsOff } from '../components/PointsOff';
import { ReverseDialog } from '../components/ReverseDialog';
import { TermLine } from '../components/TermLine';
import { useOfficerConsole } from '../lib/useOfficerConsole';

/**
 * `/points` and `/points/:personId` (M2k.3): a brother's points for the term, with the formula
 * "official × 2 + unofficial", the cycles and every entry with its reason. `/points` is the caller's own page; a parent
 * sees a linked child's (the first, or `?person`). The server decides who may read whom. One of the four gets the
 * "Reverse" action on another brother's awards.
 */
export default function PersonPointsPage() {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const subject = useSubject();
  const { personId } = useParams();
  const [params, setParams] = useSearchParams();
  const parent = subject?.memberType === 'parent';
  const children = subject?.linkedMemberIds ?? [];
  const target: ID | null =
    personId ?? (parent ? (params.get('person') ?? children[0] ?? null) : null);
  const status = usePointsStatus();
  const enabled = status.data?.enabled === true;
  const person = usePersonPoints(target, params.get('term'), enabled);
  const own = !!person.data && !parent && !personId;
  const { console, acts } = useOfficerConsole(person.data?.chapterId ?? null, enabled && !parent);
  const mayReverse = acts && (console.data?.capacities.length ?? 0) > 0 && !own;
  const [reversing, setReversing] = useState<PointsEntry | null>(null);

  const title = person.data
    ? own
      ? t('points.person.titleOwn')
      : t('points.person.titleOf', { name: text(person.data.displayName) })
    : t('shell.routes.points');
  const header = (
    <PageHeader
      title={title}
      description={t('points.person.description')}
      {...(!parent
        ? { backLink: { to: paths.chapterPoints(), label: t('points.person.back') } }
        : {})}
    />
  );

  if (status.isPending || (enabled && person.isPending))
    return (
      <>
        {header}
        <DetailSkeleton />
      </>
    );
  if (status.error || person.error)
    return (
      <>
        {header}
        <ErrorState
          error={status.error ?? person.error}
          onRetry={() => {
            void status.refetch();
            void person.refetch();
          }}
        />
      </>
    );
  if (!enabled || !person.data)
    return (
      <>
        {header}
        <PointsOff />
      </>
    );

  const data = person.data;
  const closed = (entry: PointsEntry) =>
    console.data?.months.some((m) => m.month === entry.bookedMonth && m.state === 'closed') ??
    false;

  return (
    <>
      {header}
      <PageStack>
        {parent && children.length > 1 ? (
          <ChildSelect
            ids={children}
            value={target ?? ''}
            onChange={(id) =>
              setParams(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  next.set('person', id);
                  return next;
                },
                { replace: true },
              )
            }
          />
        ) : null}
        <SectionCard title={t('points.person.total')} description={<TermLine term={data.term} />}>
          <div className="flex flex-col gap-4">
            <p className="text-4xl font-semibold tabular-nums-lining">{fmt.number(data.total)}</p>
            <p className="text-sm text-muted-foreground">
              {t('points.person.formula', {
                base: fmt.number(data.officialBase),
                unofficial: fmt.number(data.unofficial),
                total: fmt.number(data.total),
              })}
            </p>
            <CycleBar cycles={data.cycles} />
          </div>
        </SectionCard>
        <Section title={t('points.history.title')}>
          <EntryHistory
            entries={data.entries}
            {...(mayReverse ? { onReverse: setReversing } : {})}
          />
        </Section>
      </PageStack>
      {mayReverse ? (
        <ReverseDialog
          entry={reversing}
          subjectId={data.subjectId}
          monthClosed={reversing ? closed(reversing) : false}
          onOpenChange={(open) => {
            if (!open) setReversing(null);
          }}
        />
      ) : null}
    </>
  );
}

function ChildOption({ id }: { id: ID }) {
  const { text } = useLocalized();
  const person = usePersonPoints(id, null);
  return <option value={id}>{person.data ? text(person.data.displayName) : id}</option>;
}

/** A parent with more than one linked child picks whose points to see. */
function ChildSelect({
  ids,
  value,
  onChange,
}: {
  ids: ID[];
  value: ID;
  onChange: (id: ID) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('points.person.child')}</Label>
      <select
        id={id}
        className="h-11 w-full max-w-sm rounded-md border border-input bg-card px-3 text-base focus-ring"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {ids.map((childId) => (
          <ChildOption key={childId} id={childId} />
        ))}
      </select>
    </div>
  );
}
