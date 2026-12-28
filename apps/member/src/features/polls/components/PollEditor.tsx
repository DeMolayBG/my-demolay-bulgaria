import { ArrowDownIcon, ArrowUpIcon, PlusIcon, SaveIcon, Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { FormErrorAlert } from '@/components/common/FormFields';
import { InfoNotice } from '@/components/common/InfoNotice';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useClosePoll, usePoll, useSavePoll } from '@/data/hooks';
import {
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_MAX,
  POLL_QUESTION_MAX,
  type ID,
  type Locale,
  type LocalizedText,
  type Poll,
  type PollKind,
  type PollResults,
  type PollTarget,
} from '@/domain';
import { isoToSofiaWallTime, sofiaWallTimeToIso } from '@/i18n/public';
import { clock } from '@/lib/clock';

const LOCALES: Locale[] = ['en', 'bg'];
const DAY_MS = 24 * 60 * 60 * 1000;

interface Draft {
  question: LocalizedText;
  kind: PollKind;
  maxChoices: string;
  results: PollResults;
  closesDate: string;
  closesTime: string;
  options: LocalizedText[];
}

/** A new poll closes in 7 days, or one hour before an event that starts sooner. */
function defaultCloses(eventStartsAt: string | null): string {
  const week = clock.now().getTime() + 7 * DAY_MS;
  if (!eventStartsAt) return new Date(week).toISOString();
  const beforeEvent = new Date(eventStartsAt).getTime() - 60 * 60 * 1000;
  return new Date(Math.min(week, beforeEvent)).toISOString();
}

function toDraft(poll: Poll | null, eventStartsAt: string | null): Draft {
  const closes = isoToSofiaWallTime(poll?.closesAt ?? defaultCloses(eventStartsAt));
  return {
    question: poll ? { ...poll.question } : { en: '', bg: '' },
    kind: poll?.kind ?? 'single',
    maxChoices: poll?.maxChoices ? String(poll.maxChoices) : '2',
    results: poll?.results ?? 'anonymous',
    closesDate: closes.date,
    closesTime: closes.time,
    options: poll
      ? poll.options.map((option) => ({ ...option.label }))
      : [
          { en: '', bg: '' },
          { en: '', bg: '' },
        ],
  };
}

/**
 * The poll editor under a saved post or event (M2j.3): question in both languages, one or several
 * answers, 2 to 10 options added, removed and reordered with buttons, the closing time, and named or
 * anonymous results with a line on each. Once someone has voted only the closing time can change.
 * The server checks everything again; its message is shown above the buttons.
 */
export function PollEditor({
  target,
  targetId,
  eventStartsAt = null,
}: {
  target: PollTarget;
  targetId: ID;
  /** Event polls must close before the event starts. */
  eventStartsAt?: string | null;
}) {
  const { t } = useTranslation();
  const query = usePoll(target, targetId);
  if (query.isPending) return null;
  const poll = query.data ?? null;
  if (poll && !poll.canManage) return null;
  return (
    <PollEditorForm
      key={poll?.id ?? 'new'}
      target={target}
      targetId={targetId}
      poll={poll}
      eventStartsAt={eventStartsAt}
      title={t('polls.editor.title')}
    />
  );
}

function PollEditorForm({
  target,
  targetId,
  poll,
  eventStartsAt,
  title,
}: {
  target: PollTarget;
  targetId: ID;
  poll: Poll | null;
  eventStartsAt: string | null;
  title: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const save = useSavePoll();
  const close = useClosePoll();
  const [open, setOpen] = useState(poll !== null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(poll, eventStartsAt));
  const [error, setError] = useState<string | null>(null);
  const locked = poll?.hasVotes ?? false;
  const closed = poll?.closed ?? false;

  const update = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));
  const setOption = (index: number, locale: Locale, value: string) =>
    update({
      options: draft.options.map((option, i) =>
        i === index ? { ...option, [locale]: value } : option,
      ),
    });
  const move = (index: number, by: -1 | 1) => {
    const next = [...draft.options];
    const [item] = next.splice(index, 1);
    if (item) next.splice(index + by, 0, item);
    update({ options: next });
  };

  const onSave = () => {
    setError(null);
    save.mutate(
      {
        target,
        targetId,
        input: {
          question: draft.question,
          kind: draft.kind,
          maxChoices: draft.kind === 'multiple' ? Number(draft.maxChoices) : null,
          results: draft.results,
          closesAt: sofiaWallTimeToIso(draft.closesDate, draft.closesTime || '00:00'),
          options: draft.options.map((label) => ({ label })),
        },
      },
      {
        onSuccess: () => toast.success(t('polls.editor.saved')),
        onError: (caught) => {
          const { key, params } = errorMessageKey(caught);
          setError(t(key, params));
        },
      },
    );
  };

  if (!open) {
    return (
      <Section title={title} headingLevel={2}>
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => setOpen(true)}
        >
          <PlusIcon aria-hidden="true" />
          {t('polls.editor.add')}
        </Button>
      </Section>
    );
  }

  return (
    <Section title={title} headingLevel={2}>
      <div className="flex flex-col gap-5 rounded-lg border bg-card p-4">
        {locked && !closed ? <InfoNotice tone="info">{t('polls.editor.locked')}</InfoNotice> : null}
        <FormErrorAlert message={error ?? undefined} />

        <div className="grid gap-4 md:grid-cols-2">
          {LOCALES.map((locale) => (
            <div key={locale} className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-q-${locale}`}>
                {t('polls.editor.question')} ({t(`languages.${locale}`)})
              </Label>
              <Input
                id={`${id}-q-${locale}`}
                lang={locale}
                value={draft.question[locale]}
                maxLength={POLL_QUESTION_MAX}
                disabled={locked}
                onChange={(event) =>
                  update({ question: { ...draft.question, [locale]: event.target.value } })
                }
              />
            </div>
          ))}
        </div>

        <fieldset className="flex flex-col gap-2" disabled={locked}>
          <legend className="mb-1 text-sm font-medium">{t('polls.editor.kind')}</legend>
          <RadioGroup
            value={draft.kind}
            onValueChange={(value) => update({ kind: value as PollKind })}
            className="flex flex-wrap gap-4"
            disabled={locked}
          >
            {(['single', 'multiple'] as const).map((kind) => (
              <div key={kind} className="flex items-center gap-2">
                <RadioGroupItem id={`${id}-kind-${kind}`} value={kind} />
                <Label htmlFor={`${id}-kind-${kind}`} className="font-normal">
                  {t(`polls.editor.${kind}`)}
                </Label>
              </div>
            ))}
          </RadioGroup>
          {draft.kind === 'multiple' ? (
            <div className="flex max-w-xs flex-col gap-1.5">
              <Label htmlFor={`${id}-max`}>{t('polls.editor.maxChoices')}</Label>
              <Input
                id={`${id}-max`}
                type="number"
                inputMode="numeric"
                min={2}
                max={draft.options.length}
                value={draft.maxChoices}
                onChange={(event) => update({ maxChoices: event.target.value })}
              />
            </div>
          ) : null}
        </fieldset>

        <fieldset className="flex flex-col gap-3" disabled={locked}>
          <legend className="mb-1 text-sm font-medium">{t('polls.editor.options')}</legend>
          <ol className="flex flex-col gap-3">
            {draft.options.map((option, index) => {
              const number = index + 1;
              return (
                <li key={index} className="flex flex-col gap-2 rounded-md border p-3">
                  <div className="grid gap-2 md:grid-cols-2">
                    {LOCALES.map((locale) => (
                      <div key={locale} className="flex flex-col gap-1">
                        <Label htmlFor={`${id}-o-${index}-${locale}`} className="font-normal">
                          {t('polls.editor.option', { number })} ({t(`languages.${locale}`)})
                        </Label>
                        <Input
                          id={`${id}-o-${index}-${locale}`}
                          lang={locale}
                          value={option[locale]}
                          maxLength={POLL_OPTION_MAX}
                          onChange={(event) => setOption(index, locale, event.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={t('polls.editor.moveUp', { number })}
                      disabled={locked || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ArrowUpIcon aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={t('polls.editor.moveDown', { number })}
                      disabled={locked || index === draft.options.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ArrowDownIcon aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={t('polls.editor.removeOption', { number })}
                      disabled={locked || draft.options.length <= POLL_MIN_OPTIONS}
                      onClick={() =>
                        update({ options: draft.options.filter((_, i) => i !== index) })
                      }
                    >
                      <Trash2Icon aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={locked || draft.options.length >= POLL_MAX_OPTIONS}
            onClick={() => update({ options: [...draft.options, { en: '', bg: '' }] })}
          >
            <PlusIcon aria-hidden="true" />
            {t('polls.editor.addOption')}
          </Button>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-date`}>{t('polls.editor.closesDate')}</Label>
              <Input
                id={`${id}-date`}
                type="date"
                value={draft.closesDate}
                disabled={closed}
                onChange={(event) => update({ closesDate: event.target.value })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-time`}>{t('polls.editor.closesTime')}</Label>
              <Input
                id={`${id}-time`}
                type="time"
                value={draft.closesTime}
                disabled={closed}
                onChange={(event) => update({ closesTime: event.target.value })}
              />
            </div>
          </div>
          {target === 'event' ? (
            <p className="text-sm text-muted-foreground">{t('polls.editor.closesHintEvent')}</p>
          ) : null}
        </div>

        <fieldset className="flex flex-col gap-2" disabled={locked}>
          <legend className="mb-1 text-sm font-medium">{t('polls.editor.results')}</legend>
          <RadioGroup
            value={draft.results}
            onValueChange={(value) => update({ results: value as PollResults })}
            className="flex flex-col gap-3"
            disabled={locked}
          >
            {(['anonymous', 'named'] as const).map((results) => (
              <div key={results} className="flex items-start gap-2">
                <RadioGroupItem
                  id={`${id}-res-${results}`}
                  value={results}
                  aria-describedby={`${id}-res-${results}-hint`}
                  className="mt-0.5"
                />
                <div className="flex flex-col">
                  <Label htmlFor={`${id}-res-${results}`} className="font-normal">
                    {t(`polls.editor.${results}`)}
                  </Label>
                  <span id={`${id}-res-${results}-hint`} className="text-sm text-muted-foreground">
                    {t(`polls.editor.${results}Hint`)}
                  </span>
                </div>
              </div>
            ))}
          </RadioGroup>
        </fieldset>

        {!closed ? (
          <div className="flex flex-wrap gap-2 border-t pt-4">
            <Button type="button" disabled={save.isPending} onClick={onSave}>
              {save.isPending ? <Spinner aria-hidden="true" /> : <SaveIcon aria-hidden="true" />}
              {t('polls.editor.save')}
            </Button>
            {poll ? (
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="outline" disabled={close.isPending}>
                    {t('polls.editor.close')}
                  </Button>
                }
                title={t('polls.editor.closeTitle')}
                description={t('polls.editor.closeDescription')}
                confirmLabel={t('polls.editor.close')}
                onConfirm={() =>
                  close.mutateAsync(poll.id).then(
                    () => void toast.success(t('polls.editor.closedToast')),
                    (caught: unknown) => {
                      const { key, params } = errorMessageKey(caught);
                      setError(t(key, params));
                    },
                  )
                }
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </Section>
  );
}
