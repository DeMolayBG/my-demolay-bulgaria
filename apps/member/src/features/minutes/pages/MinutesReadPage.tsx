import { PencilLineIcon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';

import { effectivePermissions, useCan, useSubject } from '@/auth';
import { ErrorState } from '@/components/common/ErrorState';
import { FormErrorAlert } from '@/components/common/FormFields';
import { DetailSkeleton } from '@/components/common/LoadingSkeletons';
import { InfoNotice } from '@/components/common/InfoNotice';
import { PageHeader } from '@/components/common/PageHeader';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { PageStack, Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import {
  useApproveMinutes,
  useChapterOfficers,
  useMinutes,
  useReopenMinutes,
  useReturnMinutes,
  useSubmitMinutes,
} from '@/data/hooks';
import type { Minutes } from '@/domain/types/minutes';
import { MINUTES_AGENDA_KEYS, MINUTES_GROUPS } from '@/domain/types/minutes';
import { useFormatters, useLocalized } from '@/i18n/public';

import { TextArea } from '../components/fields';
import { MinutesStatusBadge } from '../components/MinutesStatusBadge';
import { attendanceCounts, centsText, mayApprove, mayDraft } from '../minutesView';

import MinutesEditorPage from './MinutesEditorPage';

/** `/minutes/:minutesId` (M2e.3): read, print, submit, return, approve and reopen. */
export default function MinutesReadPage() {
  const { t } = useTranslation();
  const { minutesId } = useParams();
  const [params] = useSearchParams();
  const query = useMinutes(minutesId ?? null);

  if (query.data?.status === 'draft' && params.get('edit') === '1') return <MinutesEditorPage />;
  return (
    <>
      <PageHeader
        title={
          query.data
            ? t('minutes.docTitle', { number: query.data.number, year: query.data.year })
            : t('minutes.title')
        }
      />
      <PageStack>
        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !query.data ? (
          <DetailSkeleton />
        ) : (
          <ReadBody minutes={query.data} />
        )}
      </PageStack>
    </>
  );
}

type Dialog = 'return' | 'reopen' | null;

function ReadBody({ minutes: m }: { minutes: Minutes }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const subject = useSubject();
  const [, setParams] = useSearchParams();
  const grant = useCan('minutes.draft', { chapterId: m.chapterId });
  const canApprove = useCan('minutes.approve', { chapterId: m.chapterId });
  const officers = useChapterOfficers(m.chapterId);
  const submit = useSubmitMinutes();
  const approve = useApproveMinutes();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState<string | null>(null);
  const drafter = mayDraft(grant, subject?.userId, officers.data);
  const sysadmin =
    !!subject &&
    effectivePermissions(subject).some(
      (g) => g.permission === 'minutes.approve' && g.scope.level === 'system',
    );
  const approver = mayApprove(
    canApprove,
    sysadmin,
    subject?.userId,
    m.draftedBy?.userId,
    officers.data,
  );
  const counts = attendanceCounts(m.attendance);
  const nameOf = (p: Minutes['stations'][number]['person']) =>
    p ? text(p.displayName) : t('minutes.stationEmpty');

  const act = async (run: () => Promise<unknown>, done: string) => {
    setError(null);
    try {
      await run();
      toast.success(t(done));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <MinutesStatusBadge status={m.status} />
        {m.status === 'draft' && drafter ? (
          <Button size="sm" variant="outline" onClick={() => setParams({ edit: '1' })}>
            <PencilLineIcon aria-hidden="true" />
            {t('minutes.edit')}
          </Button>
        ) : null}
        {m.status === 'draft' && drafter ? (
          <Button
            size="sm"
            disabled={submit.isPending}
            onClick={() => void act(() => submit.mutateAsync(m.id), 'minutes.submitted')}
          >
            {t('minutes.actions.submit')}
          </Button>
        ) : null}
        {m.status === 'submitted' && approver ? (
          <>
            <Button
              size="sm"
              disabled={approve.isPending}
              onClick={() =>
                void act(async () => {
                  const result = await approve.mutateAsync(m.id);
                  if (result.mirrored > 0) {
                    toast.info(t('minutes.mirrored', { count: result.mirrored }));
                  }
                  if (result.differences.length > 0) {
                    toast.info(t('minutes.differences', { count: result.differences.length }));
                  }
                }, 'minutes.approved')
              }
            >
              {approve.isPending ? <Spinner aria-hidden="true" /> : null}
              {t('minutes.actions.approve')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialog('return')}>
              {t('minutes.actions.return')}
            </Button>
          </>
        ) : null}
        {m.status === 'approved' && sysadmin ? (
          <Button size="sm" variant="outline" onClick={() => setDialog('reopen')}>
            {t('minutes.actions.reopen')}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => window.print()}>
          <PrinterIcon aria-hidden="true" />
          {t('minutes.print')}
        </Button>
      </div>
      <FormErrorAlert message={error ?? undefined} />
      {m.returnNote && m.status === 'draft' ? (
        <InfoNotice tone="warning">{t('minutes.returnedNote', { note: m.returnNote })}</InfoNotice>
      ) : null}

      <Section title={t('minutes.sections.header')}>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Row label={t('minutes.fields.meetingDate')} value={format.date(m.meetingDate)} />
          <Row label={t('minutes.fields.place')} value={m.place} />
          <Row label={t('minutes.fields.openedInitiatoryAt')} value={m.openedInitiatoryAt} />
          <Row label={t('minutes.fields.openedDemolayAt')} value={m.openedDemolayAt} />
          <Row label={t('minutes.fields.closedAt')} value={m.closedAt} />
          <Row label={t('minutes.fields.visitorsWelcomedBy')} value={m.visitorsWelcomedBy} />
        </dl>
        {m.draftedBy ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t('minutes.draftedBy', { name: text(m.draftedBy.displayName) })}
          </p>
        ) : null}
        {m.approvedBy ? (
          <p className="text-sm text-muted-foreground">
            {t('minutes.approvedBy', { name: text(m.approvedBy.displayName) })}
          </p>
        ) : null}
      </Section>

      <Section title={t('minutes.sections.stations')}>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {m.stations.map((s) => (
            <Row
              key={s.officeCode}
              label={t(`offices.names.${s.officeCode}`)}
              value={nameOf(s.person)}
            />
          ))}
        </dl>
      </Section>

      <Section title={t('minutes.sections.attendance')}>
        <p className="mb-2 text-sm">{t('minutes.attendanceCounts', counts)}</p>
        {MINUTES_GROUPS.map((g) => {
          const rows = m.attendance.filter((a) => a.group === g);
          if (rows.length === 0) return null;
          return (
            <div key={g} className="mb-3">
              <h3 className="text-sm font-semibold">{t(`minutes.attendance.group.${g}`)}</h3>
              <ul className="text-sm">
                {rows.map((a) => (
                  <li key={a.id}>
                    {a.person ? text(a.person.displayName) : (a.visitor?.name ?? '')}
                    {': '}
                    {t(`minutes.attendance.status.${a.status}`)}
                    {a.excuseApproved ? ` (${t('minutes.attendance.excuseApproved')})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </Section>

      <Section title={t('minutes.sections.agenda')}>
        <dl className="flex flex-col gap-2 text-sm">
          {MINUTES_AGENDA_KEYS.map((key) => {
            const v = m.agenda[key];
            if (v === null || v === undefined || v === '') return null;
            return (
              <Row
                key={key}
                label={t(`minutes.agenda.${key}`)}
                value={typeof v === 'boolean' ? t(v ? 'minutes.yes' : 'minutes.no') : String(v)}
              />
            );
          })}
        </dl>
      </Section>

      <Section title={t('minutes.sections.money')}>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Row label={t('minutes.money.opening')} value={centsText(m.money.openingBalanceCents)} />
          <Row label={t('minutes.money.received')} value={centsText(m.money.receivedCents)} />
          <Row label={t('minutes.money.spent')} value={centsText(m.money.spentCents)} />
          <Row label={t('minutes.money.balance')} value={centsText(m.money.balanceCents)} />
        </dl>
      </Section>

      <Section title={t('minutes.sections.decisions')}>
        {m.decisions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('minutes.decisions.empty')}</p>
        ) : (
          <ul className="text-sm">
            {m.decisions.map((d) => (
              <li key={d.id}>
                {t(`offices.names.${d.officeCode}`)}
                {': '}
                {nameOf(d.person)}
                {' ('}
                {t(`minutes.decisions.kinds.${d.kind}`)}
                {')'}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('minutes.sections.ballot')}>
        <p className="text-sm">{t('minutes.ballotCounts', { ...m.ballotCounts })}</p>
        {m.ballot === null ? (
          <p className="text-sm text-muted-foreground">{t('minutes.ballot.hidden')}</p>
        ) : (
          <ul className="text-sm">
            {m.ballot.map((b) => (
              <li key={b.id}>
                {b.candidateName}
                {': '}
                {t(`minutes.ballot.readings.${b.reading}`)}
                {b.result ? `, ${t(`minutes.ballot.results.${b.result}`)}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {dialog ? <NoteDialog minutes={m} kind={dialog} onClose={() => setDialog(null)} /> : null}
    </>
  );
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <div className="flex flex-col">
      <dt className="font-medium">{label}</dt>
      <dd className="whitespace-pre-wrap">{value}</dd>
    </div>
  );
}

/** Return for changes (with a note) or reopen approved minutes (sysadmin, with a reason). */
function NoteDialog({
  minutes,
  kind,
  onClose,
}: {
  minutes: Minutes;
  kind: 'return' | 'reopen';
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const back = useReturnMinutes();
  const reopen = useReopenMinutes();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pending = back.isPending || reopen.isPending;
  const confirm = async () => {
    setError(null);
    try {
      if (kind === 'return') await back.mutateAsync({ minutesId: minutes.id, note });
      else await reopen.mutateAsync({ minutesId: minutes.id, reason: note });
      toast.success(t(kind === 'return' ? 'minutes.returned' : 'minutes.reopened'));
      onClose();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(kind === 'return' ? 'minutes.returnTitle' : 'minutes.reopenTitle')}
      description={t('minutes.noteHint')}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="button" disabled={pending} onClick={() => void confirm()}>
            {pending ? <Spinner aria-hidden="true" /> : null}
            {t(kind === 'return' ? 'minutes.actions.return' : 'minutes.actions.reopen')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <FormErrorAlert message={error ?? undefined} />
        <TextArea
          label={t(kind === 'return' ? 'minutes.returnNote' : 'minutes.reopenReason')}
          value={note}
          maxLength={500}
          onChange={setNote}
        />
      </div>
    </ResponsiveDialog>
  );
}
