import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { toast } from 'sonner';

import {
  ConfirmDialog,
  ErrorState,
  InfoNotice,
  KeyValueList,
  PageHeader,
  Section,
} from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  useApplication,
  useApplicationRestricted,
  useInitiateApplication,
  useMarkApplicationReady,
  useRecordApplicationBallot,
  useRecordApplicationStep,
  useStartApplicationReview,
  useWithdrawApplication,
} from '@/data/hooks';
import { errorMessageKey } from '@/data/errors';
import type { ApplicationDetail, ApplicationStep } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { applicantName, statusTone } from '../applicationView';
import { BallotDialog, DateDialog } from '../components/ApplicationDialogs';

const STEP_LABEL: Record<ApplicationStep, string> = {
  first_reading: 'apply.detail.firstReading',
  second_reading: 'apply.detail.secondReading',
  interview: 'apply.detail.interview',
};

type Open =
  { kind: 'step'; step: ApplicationStep } | { kind: 'ballot' } | { kind: 'initiate' } | null;

/** One application for the Chairman (M2h.10): the facts, the steps in order and the confidential part. */
export default function ApplicationDetailPage() {
  const { t } = useTranslation();
  const { applicationId = '' } = useParams();
  const query = useApplication(applicationId);
  const back = { to: paths.applications(), label: t('apply.detail.back') };

  if (query.isPending) {
    return <PageHeader title={t('apply.list.title')} backLink={back} />;
  }
  if (query.isError) {
    return (
      <>
        <PageHeader title={t('apply.list.title')} backLink={back} />
        <ErrorState
          error={query.error}
          title={t('apply.detail.notFound')}
          onRetry={() => void query.refetch()}
        />
      </>
    );
  }
  return <ApplicationView application={query.data} back={back} />;
}

function ApplicationView({
  application: a,
  back,
}: {
  application: ApplicationDetail;
  back: { to: string; label: string };
}) {
  const { t } = useTranslation();
  const { lang, text } = useLocalized();
  const format = useFormatters();
  const [open, setOpen] = useState<Open>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const start = useStartApplicationReview();
  const step = useRecordApplicationStep();
  const ready = useMarkApplicationReady();
  const ballot = useRecordApplicationBallot();
  const initiate = useInitiateApplication();
  const withdraw = useWithdrawApplication();
  const full = useApplicationRestricted(a.id, { enabled: showFull && a.canReadRestricted });

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      toast.success(t('apply.detail.saved'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };
  const day = (value: string | null) => (value ? format.date(value) : t('apply.detail.notYet'));
  const name = applicantName(a, lang) ?? t('apply.list.removed');
  const open_ = ['submitted', 'in_review', 'ready_for_ballot', 'elected', 'deferred'].includes(
    a.status,
  );

  return (
    <>
      <PageHeader
        title={name}
        backLink={back}
        meta={
          <>
            <Badge variant={statusTone(a.status)}>{t(`apply.status.${a.status}`)}</Badge>
            <span className="text-sm text-muted-foreground">
              {t('apply.detail.reference', { reference: a.reference })} · {text(a.chapterName)}
            </span>
          </>
        }
        actions={
          a.canAct && open_ ? (
            <Button variant="outline" onClick={() => setWithdrawOpen(true)}>
              {t('apply.detail.withdraw')}
            </Button>
          ) : null
        }
      />

      {a.scrubbed ? (
        <InfoNotice className="mb-6">{t('apply.detail.scrubbed')}</InfoNotice>
      ) : (
        <Section title={t('apply.detail.applicant')}>
          <KeyValueList
            layout="grid"
            items={[
              { id: 'age', label: t('apply.detail.age'), value: a.age },
              {
                id: 'birth',
                label: t('apply.detail.birthDate'),
                value: a.birthDate ? format.date(a.birthDate) : null,
              },
              { id: 'email', label: t('apply.form.email'), value: a.email },
              { id: 'phone', label: t('apply.form.phone'), value: a.phone },
              { id: 'city', label: t('apply.form.city'), value: a.city },
              { id: 'school', label: t('apply.detail.school'), value: a.schoolName },
              { id: 'interests', label: t('apply.detail.interests'), value: a.interests },
              { id: 'heard', label: t('apply.detail.howHeard'), value: a.howHeard },
              {
                id: 'parents',
                label: t('apply.detail.parents'),
                value: a.parents.length
                  ? a.parents
                      .map((p) => [p.name, p.relation, p.email, p.phone].filter(Boolean).join(', '))
                      .join('; ')
                  : null,
              },
              {
                id: 'consent',
                label: t('apply.detail.parentConsent'),
                value: a.parentConsent ? t('apply.detail.yes') : t('apply.detail.no'),
              },
            ]}
          />
        </Section>
      )}

      <Section title={t('apply.detail.steps')}>
        <ol className="flex flex-col gap-3">
          {(['first_reading', 'second_reading', 'interview'] as const).map((s) => {
            const on =
              s === 'first_reading'
                ? a.firstReadingOn
                : s === 'second_reading'
                  ? a.secondReadingOn
                  : a.interviewOn;
            return (
              <li key={s} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium">{t(STEP_LABEL[s])}</span>: {day(on)}
                </span>
                {a.canAct && a.status === 'in_review' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setOpen({ kind: 'step', step: s })}
                    aria-label={`${t('apply.detail.recordStep')}: ${t(STEP_LABEL[s])}`}
                  >
                    {t('apply.detail.recordStep')}
                  </Button>
                ) : null}
              </li>
            );
          })}
          <li>
            <span className="font-medium">{t('apply.detail.ballot')}</span>:{' '}
            {a.ballotMinutes
              ? `${t(`apply.status.${a.ballotResult ?? 'elected'}`)} (${t(
                  'apply.detail.ballotFrom',
                  {
                    number: a.ballotMinutes.number,
                    year: a.ballotMinutes.year,
                    date: format.date(a.ballotMinutes.meetingDate),
                  },
                )})`
              : t('apply.detail.notYet')}
          </li>
          <li>
            <span className="font-medium">{t('apply.detail.initiated')}</span>: {day(a.initiatedOn)}
          </li>
        </ol>
        {a.canAct ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {a.status === 'submitted' ? (
              <Button onClick={() => void run(() => start.mutateAsync(a.id))}>
                {t('apply.detail.startReview')}
              </Button>
            ) : null}
            {a.status === 'in_review' ? (
              <Button onClick={() => void run(() => ready.mutateAsync(a.id))}>
                {t('apply.detail.markReady')}
              </Button>
            ) : null}
            {a.status === 'ready_for_ballot' || a.status === 'deferred' ? (
              <Button onClick={() => setOpen({ kind: 'ballot' })}>
                {t('apply.detail.recordBallot')}
              </Button>
            ) : null}
            {a.status === 'elected' ? (
              <Button onClick={() => setOpen({ kind: 'initiate' })}>
                {t('apply.detail.initiate')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Section>

      {a.restricted ? (
        <Section title={t('apply.detail.restricted')}>
          <KeyValueList
            layout="rows"
            items={[
              {
                id: 'belief',
                label: t('apply.detail.belief'),
                value: a.restricted.beliefGiven
                  ? t('apply.detail.beliefGiven')
                  : t('apply.detail.beliefMissing'),
              },
              {
                id: 'sponsors',
                label: t('apply.detail.sponsors'),
                value: a.restricted.sponsorNames.join(', '),
              },
              {
                id: 'lodge',
                label: t('apply.detail.sponsorLodge'),
                value: a.restricted.sponsorLodge,
              },
              {
                id: 'statuses',
                label: t('apply.detail.parentStatuses'),
                value:
                  a.restricted.parentStatuses
                    .filter((s) => s !== null)
                    .map((s) => t(`apply.form.parentStatuses.${s}`))
                    .join(', ') || null,
              },
              {
                id: 'relatives',
                label: t('apply.form.relatives'),
                value: t('apply.detail.relatives', { count: a.restricted.relativesCount }),
              },
            ]}
          />
          {a.canReadRestricted && !showFull ? (
            <Button className="mt-4" variant="outline" onClick={() => setShowFull(true)}>
              {t('apply.detail.readFull')}
            </Button>
          ) : null}
          {showFull && full.data ? (
            <div className="mt-4">
              <h3 className="mb-2 font-semibold">{t('apply.detail.full')}</h3>
              <KeyValueList
                layout="rows"
                items={[
                  {
                    id: 'beliefText',
                    label: t('apply.detail.belief'),
                    value: full.data.beliefAnswer,
                  },
                  {
                    id: 'relativesList',
                    label: t('apply.form.relatives'),
                    value:
                      full.data.masonicRelatives
                        .map((r) => [r.name, r.relationship].filter(Boolean).join(', '))
                        .join('; ') || null,
                  },
                ]}
              />
            </div>
          ) : null}
        </Section>
      ) : null}

      {open?.kind === 'step' ? (
        <DateDialog
          open
          onOpenChange={(next) => !next && setOpen(null)}
          title={t('apply.detail.stepDialog', { step: t(STEP_LABEL[open.step]) })}
          label={t('apply.detail.stepDate')}
          onSave={(on) => step.mutateAsync({ id: a.id, step: open.step, on })}
        />
      ) : null}
      {open?.kind === 'initiate' ? (
        <DateDialog
          open
          onOpenChange={(next) => !next && setOpen(null)}
          title={t('apply.detail.initiateDialog')}
          hint={t('apply.detail.initiateHint')}
          label={t('apply.detail.initiateDate')}
          onSave={(on) => initiate.mutateAsync({ id: a.id, on })}
        />
      ) : null}
      {open?.kind === 'ballot' ? (
        <BallotDialog
          open
          onOpenChange={(next) => !next && setOpen(null)}
          chapterId={a.chapterId}
          onSave={(minutesId) => ballot.mutateAsync({ id: a.id, minutesId })}
        />
      ) : null}
      <ConfirmDialog
        open={withdrawOpen}
        onOpenChange={setWithdrawOpen}
        title={t('apply.detail.withdrawTitle')}
        description={t('apply.detail.withdrawBody')}
        confirmLabel={t('apply.detail.withdraw')}
        variant="destructive"
        onConfirm={() => run(() => withdraw.mutateAsync(a.id))}
      />
    </>
  );
}
