import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog, EmptyState, ListSkeleton, ErrorState, Section } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  useAdminApplyPoints,
  usePointsCatalogue,
  usePointsProposals,
  useProposePoints,
  useVotePoints,
  useWithdrawProposal,
} from '@/data/hooks';
import type {
  PointsActivityCode,
  PointsCapacity,
  PointsConsole,
  PointsProposal,
  PointsProposalInput,
} from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

import { capacityLabel, categoryName } from '../lib/labels';
import { dayOffset } from '../lib/dates';
import { ActivityField, BrotherField, DateField, PointsField, ReasonField } from './fields';
import { useSubmitState } from './useSubmitState';

type Kind = 'exceptional' | 'after_close';

/**
 * The proposals tab (M2k.4): an exceptional credit (1 to 50) or an activity in a closed month goes to the four, and
 * passes only when all four approve. The Chairman votes in a concerned officer's seat; a system administrator votes
 * for a vacant seat, with a reason, or applies an after-close change alone.
 */
export function ProposalsTab({ console }: { console: PointsConsole }) {
  const { t } = useTranslation();
  const proposes = console.capacities.length > 0 || console.isSysadmin;
  return (
    <div className="flex flex-col gap-8">
      {proposes ? (
        <Section
          title={t('points.exceptional.title')}
          description={t('points.exceptional.description')}
        >
          <ProposeForm console={console} />
        </Section>
      ) : null}
      <ProposalList console={console} />
    </div>
  );
}

function ProposeForm({ console }: { console: PointsConsole }) {
  const { t } = useTranslation();
  const kindId = useId();
  const propose = useProposePoints();
  const apply = useAdminApplyPoints();
  const submit = useSubmitState();
  const [kind, setKind] = useState<Kind>('exceptional');
  const [subjectId, setSubject] = useState('');
  const [points, setPoints] = useState('');
  const [code, setCode] = useState<PointsActivityCode | ''>('');
  const [date, setDate] = useState(dayOffset(0));
  const [reason, setReason] = useState('');

  const input = (): PointsProposalInput | null => {
    if (!subjectId || !date || !reason.trim()) return null;
    if (kind === 'exceptional')
      return points ? { subjectId, points: Number(points), activityDate: date, reason } : null;
    return code ? { subjectId, categoryCode: code, activityDate: date, reason } : null;
  };
  const send = (now: boolean) => {
    const value = input();
    if (!value) {
      submit.setError(t('points.form.required'));
      return;
    }
    void submit
      .run(() => (now ? apply.mutateAsync(value) : propose.mutateAsync(value)))
      .then((ok) => {
        if (!ok) return;
        toast.success(now ? t('points.exceptional.applied') : t('points.exceptional.done'));
        setReason('');
        setPoints('');
      });
  };

  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        send(false);
      }}
    >
      {submit.alert}
      <div className="flex flex-col gap-1">
        <Label htmlFor={kindId}>{t('points.exceptional.kind')}</Label>
        <select
          id={kindId}
          className="h-11 w-full rounded-md border border-input bg-card px-3 text-base focus-ring"
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
        >
          <option value="exceptional">{t('points.exceptional.kindExceptional')}</option>
          <option value="after_close">{t('points.exceptional.kindAfterClose')}</option>
        </select>
      </div>
      <BrotherField brothers={console.brothers} value={subjectId} onChange={setSubject} />
      {kind === 'exceptional' ? (
        <PointsField value={points} max={50} onChange={setPoints} />
      ) : (
        <ActivityField value={code} onChange={setCode} />
      )}
      <DateField value={date} onChange={setDate} />
      <ReasonField value={reason} onChange={setReason} />
      <div className="flex flex-wrap gap-2">
        {console.capacities.length > 0 ? (
          <Button type="submit" disabled={submit.busy}>
            {t('points.exceptional.submit')}
          </Button>
        ) : null}
        {console.isSysadmin && kind === 'after_close' ? (
          <Button type="button" variant="outline" disabled={submit.busy} onClick={() => send(true)}>
            {t('points.exceptional.applyNow')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function ProposalList({ console }: { console: PointsConsole }) {
  const { t } = useTranslation();
  const proposals = usePointsProposals(console.chapterId);
  if (proposals.isPending) return <ListSkeleton />;
  if (proposals.error)
    return (
      <ErrorState
        error={proposals.error}
        onRetry={() => void proposals.refetch()}
        variant="section"
      />
    );
  return (
    <Section title={t('points.proposals.title')}>
      {proposals.data.length === 0 ? (
        <EmptyState variant="compact" title={t('points.proposals.empty')} />
      ) : (
        <ul className="flex flex-col gap-4">
          {proposals.data.map((p) => (
            <ProposalCard key={p.id} proposal={p} console={console} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function ProposalCard({
  proposal: p,
  console,
}: {
  proposal: PointsProposal;
  console: PointsConsole;
}) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { text } = useLocalized();
  const catalogue = usePointsCatalogue();
  const vote = useVotePoints();
  const withdraw = useWithdrawProposal();
  const submit = useSubmitState();
  const [vacantSeat, setVacantSeat] = useState<PointsCapacity | null>(null);
  const open = p.state === 'open';
  const vacantOpen = console.isSysadmin
    ? p.seats.filter((s) => s.vote === null && console.vacant.includes(s.seat)).map((s) => s.seat)
    : [];
  const cast = (v: 'approve' | 'reject') =>
    void submit
      .run(() => vote.mutateAsync({ proposalId: p.id, vote: v }))
      .then((ok) => ok && toast.success(t('points.proposals.voted')));

  return (
    <li className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {t('points.proposals.summary', { name: text(p.displayName), points: p.points })}
        </span>
        <Badge variant={open ? 'info' : p.state === 'approved' ? 'success' : 'neutral'}>
          {t(`points.proposals.states.${p.state}`)}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        {[
          t(`points.proposals.kinds.${p.kind}`),
          p.kind === 'exceptional' ? null : categoryName(catalogue.data, p.categoryCode, text),
          fmt.date(`${p.activityDate}T12:00:00Z`),
          capacityLabel(t, p.proposerCapacity),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="text-sm">{p.reason}</p>
      <ul aria-label={t('points.proposals.votes')} className="grid gap-1 text-sm sm:grid-cols-2">
        {p.seats.map((s) => (
          <li key={s.seat}>
            <span className="font-medium">{capacityLabel(t, s.seat)}</span>
            {': '}
            {s.vote ? t(`points.proposals.vote.${s.vote.vote}`) : t('points.proposals.waiting')}
            {s.standIn
              ? ` (${t('points.proposals.standIn', { who: capacityLabel(t, s.standIn) })})`
              : null}
          </li>
        ))}
      </ul>
      {submit.alert}
      {open ? (
        <div className="flex flex-wrap gap-2">
          {p.mySeat ? (
            <>
              <Button size="sm" disabled={submit.busy} onClick={() => cast('approve')}>
                {t('points.proposals.approve')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={submit.busy}
                onClick={() => cast('reject')}
              >
                {t('points.proposals.reject')}
              </Button>
            </>
          ) : null}
          {vacantOpen.map((seat) => (
            <Button key={seat} size="sm" variant="outline" onClick={() => setVacantSeat(seat)}>
              {t('points.proposals.voteFor', { seat: capacityLabel(t, seat) })}
            </Button>
          ))}
          {p.mine ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={submit.busy}
              onClick={() =>
                void submit
                  .run(() => withdraw.mutateAsync(p.id))
                  .then((ok) => ok && toast.success(t('points.proposals.withdrawn')))
              }
            >
              {t('points.proposals.withdraw')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={vacantSeat !== null}
        onOpenChange={(o) => {
          if (!o) setVacantSeat(null);
        }}
        title={
          vacantSeat ? t('points.proposals.voteFor', { seat: capacityLabel(t, vacantSeat) }) : ''
        }
        confirmLabel={t('points.proposals.approve')}
        reason={{ label: t('points.proposals.vacantReason'), required: true, maxLength: 500 }}
        onConfirm={async ({ reason }) => {
          if (!vacantSeat) return;
          await vote.mutateAsync({ proposalId: p.id, vote: 'approve', seat: vacantSeat, reason });
          toast.success(t('points.proposals.voted'));
        }}
      />
    </li>
  );
}
