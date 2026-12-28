import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';

import { useCan, useSubject } from '@/auth';
import { ErrorState } from '@/components/common/ErrorState';
import { FilterSelect } from '@/components/common/FilterSelect';
import { FormErrorAlert } from '@/components/common/FormFields';
import { FormSkeleton } from '@/components/common/LoadingSkeletons';
import { InfoNotice } from '@/components/common/InfoNotice';
import { PageHeader } from '@/components/common/PageHeader';
import { PermissionDenied } from '@/components/common/PermissionDenied';
import { PageStack, Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ValidationError, errorMessageKey } from '@/data/errors';
import {
  useCurrentMember,
  useEvents,
  useMinutes,
  useSaveMinutes,
  useSubmitMinutes,
} from '@/data/hooks';
import type { ID } from '@/domain';
import { STATION_OFFICES } from '@/domain/offices';
import {
  BALLOT_READINGS,
  BALLOT_RESULTS,
  MINUTES_DECISION_KINDS,
  type MinutesAgenda,
  type MinutesInput,
} from '@/domain/types/minutes';
import { OFFICE_CODES } from '@/domain/types/offices';
import { toSofiaDateKey } from '@/i18n/format';
import { useFormatters } from '@/i18n/public';
import { clock } from '@/lib/clock';
import { paths } from '@/lib/routes';

import { AttendancePicker } from '../attendance/AttendancePicker';
import { CheckField, TextArea, TextInput } from '../components/fields';
import {
  attendanceCounts,
  blankMinutes,
  centsFrom,
  centsText,
  expectedBalance,
  fromKey,
  keyOf,
  mayDraft,
  minutesToInput,
} from '../minutesView';
import { usePeopleOptions } from '../usePeopleOptions';

const NONE = 'none';
const TEXT_ITEMS: ReadonlyArray<keyof MinutesAgenda> = [
  'reportBy',
  'reportOverrideNote',
  'messages',
  'balanceNote',
  'admissionsBy',
  'admissionsNotes',
  'initiated',
  'degreeOpenedAt',
  'raised',
  'electionResult',
  'otherMatters',
  'otherDecisions',
  'announcements',
];
const MONEY = [
  ['opening', 'openingBalanceCents'],
  ['received', 'receivedCents'],
  ['spent', 'spentCents'],
  ['balance', 'balanceCents'],
] as const;

/** `/minutes/new` and the draft editor of `/minutes/:minutesId?edit` (M2e.3). */
export default function MinutesEditorPage() {
  const { t } = useTranslation();
  const { minutesId } = useParams();
  const [params] = useSearchParams();
  const me = useCurrentMember();
  const existing = useMinutes(minutesId ?? null);
  const chapterId: ID | null =
    existing.data?.chapterId ?? params.get('chapter') ?? me.data?.chapterId ?? null;

  if (existing.isError) {
    return <ErrorState error={existing.error} onRetry={() => void existing.refetch()} />;
  }
  if (me.isPending || (minutesId && existing.isPending) || !chapterId) {
    return (
      <PageStack>
        <PageHeader title={t('minutes.title')} />
        <FormSkeleton />
      </PageStack>
    );
  }
  return (
    <EditorBody
      key={existing.data?.id ?? 'new'}
      chapterId={chapterId}
      minutesId={existing.data?.id ?? null}
      initial={existing.data ? minutesToInput(existing.data) : null}
      returnNote={existing.data?.returnNote ?? null}
    />
  );
}

export function EditorBody({
  chapterId,
  minutesId,
  initial,
  returnNote,
}: {
  chapterId: ID;
  minutesId: ID | null;
  initial: MinutesInput | null;
  returnNote: string | null;
}) {
  const { t } = useTranslation();
  const format = useFormatters();
  const navigate = useNavigate();
  const subject = useSubject();
  const grant = useCan('minutes.draft', { chapterId });
  const { options: people, officers } = usePeopleOptions(chapterId);
  const events = useEvents({ chapterId, category: 'meeting', includeUnpublished: true });
  const save = useSaveMinutes();
  const submit = useSubmitMinutes();
  const [input, setInput] = useState<MinutesInput | null>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  if (officers.isPending) return <FormSkeleton />;
  if (!mayDraft(grant, subject?.userId, officers.data)) {
    return <PermissionDenied description={t('minutes.cannotDraft')} />;
  }
  const value = input ?? blankMinutes(toSofiaDateKey(clock.now()), officers.data);
  const set = (patch: Partial<MinutesInput>) => setInput({ ...value, ...patch });
  const setAgenda = (patch: Partial<MinutesAgenda>) =>
    set({ agenda: { ...value.agenda, ...patch } });
  const setMoney = (patch: Partial<MinutesInput['money']>) =>
    set({ money: { ...value.money, ...patch } });
  const fieldError = (name: string) => (errors[name] ? t(errors[name]) : null);
  const counts = attendanceCounts(value.attendance);
  const expected = expectedBalance(value.money);
  const peopleWithNone = [{ value: NONE, label: t('minutes.stationEmpty') }, ...people];
  const setDecision = (index: number, patch: Partial<MinutesInput['decisions'][number]>) =>
    set({ decisions: value.decisions.map((x, i) => (i === index ? { ...x, ...patch } : x)) });
  const setBallot = (index: number, patch: Partial<MinutesInput['ballot'][number]>) =>
    set({ ballot: value.ballot.map((x, i) => (i === index ? { ...x, ...patch } : x)) });

  const run = async (andSubmit: boolean) => {
    setErrors({});
    setFormError(null);
    try {
      const saved = await save.mutateAsync({ minutesId, chapterId, input: value });
      if (andSubmit) {
        await submit.mutateAsync(saved.id);
        toast.success(t('minutes.submitted'));
      } else {
        toast.success(t('minutes.saved'));
      }
      void navigate(paths.minutesDetail(saved.id));
    } catch (caught) {
      if (caught instanceof ValidationError) setErrors(caught.fieldErrors);
      const { key, params } = errorMessageKey(caught);
      setFormError(t(key, params));
    }
  };
  const busy = save.isPending || submit.isPending;

  return (
    <>
      <PageHeader title={t('minutes.title')} description={t('minutes.description')} />
      <PageStack>
        {returnNote ? (
          <InfoNotice tone="warning">{t('minutes.returnedNote', { note: returnNote })}</InfoNotice>
        ) : null}
        <FormErrorAlert message={formError ?? undefined} />
        <Section title={t('minutes.sections.header')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextInput
              type="date"
              label={t('minutes.fields.meetingDate')}
              value={value.meetingDate}
              onChange={(meetingDate) => set({ meetingDate })}
              error={fieldError('meetingDate')}
              required
            />
            <TextInput
              label={t('minutes.fields.place')}
              value={value.place}
              maxLength={200}
              onChange={(place) => set({ place })}
              error={fieldError('place')}
              required
            />
            <FilterSelect
              label={t('minutes.fields.event')}
              value={value.eventId ?? NONE}
              onValueChange={(id) => set({ eventId: id === NONE ? null : id })}
              options={[
                { value: NONE, label: t('minutes.fields.noEvent') },
                ...(events.data ?? []).map((e) => ({
                  value: e.id,
                  label: format.date(e.startsAt),
                })),
              ]}
              triggerClassName="w-full"
            />
            <TextInput
              label={t('minutes.fields.visitorsWelcomedBy')}
              value={value.visitorsWelcomedBy ?? ''}
              maxLength={120}
              onChange={(v) => set({ visitorsWelcomedBy: v || null })}
            />
            <TextInput
              type="time"
              label={t('minutes.fields.openedInitiatoryAt')}
              value={value.openedInitiatoryAt ?? ''}
              onChange={(v) => set({ openedInitiatoryAt: v || null })}
            />
            <TextInput
              type="time"
              label={t('minutes.fields.openedDemolayAt')}
              value={value.openedDemolayAt ?? ''}
              onChange={(v) => set({ openedDemolayAt: v || null })}
              error={fieldError('openedDemolayAt')}
              required
            />
            <TextInput
              type="time"
              label={t('minutes.fields.closedAt')}
              value={value.closedAt ?? ''}
              onChange={(v) => set({ closedAt: v || null })}
              error={fieldError('closedAt')}
              required
            />
          </div>
        </Section>

        <Section title={t('minutes.sections.stations')} description={t('minutes.stationsHint')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {STATION_OFFICES.map((officeCode) => {
              const station = value.stations.find((s) => s.officeCode === officeCode);
              const current = station ? keyOf(station) : '';
              return (
                <FilterSelect
                  key={officeCode}
                  label={t(`offices.names.${officeCode}`)}
                  value={current || NONE}
                  onValueChange={(key) =>
                    set({
                      stations: STATION_OFFICES.map(
                        (code) =>
                          (code === officeCode
                            ? { officeCode: code, ...fromKey(key === NONE ? '' : key) }
                            : value.stations.find((x) => x.officeCode === code)) ?? {
                            officeCode: code,
                            personId: null,
                            userId: null,
                          },
                      ),
                    })
                  }
                  options={peopleWithNone}
                  triggerClassName="w-full"
                />
              );
            })}
          </div>
        </Section>

        <Section title={t('minutes.sections.attendance')}>
          <AttendancePicker
            rows={value.attendance}
            onChange={(attendance) => set({ attendance })}
            people={people}
          />
          {errors.attendance ? (
            <p className="text-sm font-medium text-destructive">{t(errors.attendance)}</p>
          ) : null}
        </Section>

        <Section title={t('minutes.sections.agenda')}>
          <div className="flex flex-col gap-3">
            <p className="text-sm">{t('minutes.attendanceCounts', counts)}</p>
            <CheckField
              label={t('minutes.agenda.previousAdopted')}
              checked={value.agenda.previousAdopted === true}
              onChange={(previousAdopted) => setAgenda({ previousAdopted })}
            />
            {TEXT_ITEMS.map((key) => (
              <TextArea
                key={key}
                label={t(`minutes.agenda.${key}`)}
                value={(value.agenda[key] as string | null | undefined) ?? ''}
                onChange={(v) => setAgenda({ [key]: v || null })}
              />
            ))}
          </div>
        </Section>

        <Section title={t('minutes.sections.money')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {MONEY.map(([label, field]) => (
              <TextInput
                key={field}
                label={t(`minutes.money.${label}`)}
                value={centsText(value.money[field])}
                onChange={(v) => setMoney({ [field]: centsFrom(v) })}
                error={fieldError(field)}
              />
            ))}
            <TextInput
              type="date"
              label={t('minutes.money.balanceOn')}
              value={value.money.balanceOn ?? ''}
              onChange={(v) => setMoney({ balanceOn: v || null })}
            />
          </div>
          {expected !== null ? (
            <p className="mt-2 text-sm text-muted-foreground">
              {t('minutes.money.check', { amount: centsText(expected) })}
            </p>
          ) : null}
          <div className="mt-2">
            <CheckField
              label={t('minutes.money.differs')}
              checked={value.money.balanceDiffers}
              onChange={(balanceDiffers) => setMoney({ balanceDiffers })}
            />
          </div>
        </Section>

        <Section title={t('minutes.sections.decisions')}>
          <div className="flex flex-col gap-3">
            {value.decisions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('minutes.decisions.empty')}</p>
            ) : null}
            {value.decisions.map((d, index) => (
              <div
                key={index}
                className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-end"
              >
                <FilterSelect
                  label={t('minutes.decisions.office')}
                  value={d.officeCode}
                  onValueChange={(officeCode) => setDecision(index, { officeCode })}
                  options={OFFICE_CODES.filter((c) => c !== 'nat_mc').map((c) => ({
                    value: c,
                    label: t(`offices.names.${c}`),
                  }))}
                />
                <FilterSelect
                  label={t('minutes.decisions.kind')}
                  value={d.kind}
                  onValueChange={(kind) => setDecision(index, { kind })}
                  options={MINUTES_DECISION_KINDS.map((k) => ({
                    value: k,
                    label: t(`minutes.decisions.kinds.${k}`),
                  }))}
                />
                <FilterSelect
                  label={t('minutes.decisions.person')}
                  value={keyOf(d) || NONE}
                  onValueChange={(key) => setDecision(index, fromKey(key === NONE ? '' : key))}
                  options={peopleWithNone}
                  className="sm:min-w-56"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t('minutes.decisions.remove')}
                  onClick={() => set({ decisions: value.decisions.filter((_, i) => i !== index) })}
                >
                  <Trash2Icon aria-hidden="true" />
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  set({
                    decisions: [
                      ...value.decisions,
                      { officeCode: 'mc', kind: 'elected', personId: null, userId: null },
                    ],
                  })
                }
              >
                <PlusIcon aria-hidden="true" />
                {t('minutes.decisions.add')}
              </Button>
            </div>
          </div>
        </Section>

        <Section title={t('minutes.sections.ballot')}>
          <div className="flex flex-col gap-3">
            {value.ballot.map((b, index) => (
              <div
                key={index}
                className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-end"
              >
                <TextInput
                  label={t('minutes.ballot.candidate')}
                  value={b.candidateName}
                  maxLength={120}
                  onChange={(candidateName) => setBallot(index, { candidateName })}
                />
                <FilterSelect
                  label={t('minutes.ballot.reading')}
                  value={b.reading}
                  onValueChange={(reading) => setBallot(index, { reading })}
                  options={BALLOT_READINGS.map((r) => ({
                    value: r,
                    label: t(`minutes.ballot.readings.${r}`),
                  }))}
                />
                <FilterSelect
                  label={t('minutes.ballot.result')}
                  value={b.result ?? NONE}
                  onValueChange={(result) =>
                    setBallot(index, { result: result === NONE ? null : result })
                  }
                  options={[
                    { value: NONE, label: t('minutes.ballot.results.none') },
                    ...BALLOT_RESULTS.map((r) => ({
                      value: r,
                      label: t(`minutes.ballot.results.${r}`),
                    })),
                  ]}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t('minutes.ballot.remove')}
                  onClick={() => set({ ballot: value.ballot.filter((_, i) => i !== index) })}
                >
                  <Trash2Icon aria-hidden="true" />
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  set({
                    ballot: [
                      ...value.ballot,
                      { candidateName: '', reading: 'first', result: null },
                    ],
                  })
                }
              >
                <PlusIcon aria-hidden="true" />
                {t('minutes.ballot.add')}
              </Button>
            </div>
          </div>
        </Section>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => void run(false)}>
            {save.isPending && !submit.isPending ? <Spinner aria-hidden="true" /> : null}
            {t('minutes.actions.save')}
          </Button>
          <Button type="button" disabled={busy} onClick={() => void run(true)}>
            {submit.isPending ? <Spinner aria-hidden="true" /> : null}
            {t('minutes.actions.submit')}
          </Button>
        </div>
      </PageStack>
    </>
  );
}
