import { CheckIcon, UsersIcon, VoteIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { usePoll, useVote } from '@/data/hooks';
import type { ID, Poll, PollTarget } from '@/domain';
import { useFormatters, useLocalized } from '@/i18n/public';

/** Results as horizontal bars; the count and the share are always in text, the bar is decoration. */
function PollResults({ poll }: { poll: Poll }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const { number } = useFormatters();
  const total = poll.options.reduce((sum, option) => sum + (option.count ?? 0), 0);
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {poll.options.map((option) => {
          const count = option.count ?? 0;
          const percent = total === 0 ? 0 : Math.round((count / total) * 100);
          const mine = poll.myChoices.includes(option.id);
          return (
            <li key={option.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {mine ? <CheckIcon aria-hidden="true" className="size-4 text-primary" /> : null}
                  {text(option.label)}
                  {mine ? <span className="sr-only"> ({t('polls.results.mine')})</span> : null}
                </span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {t('polls.results.votes', { count })} · {number(percent)}%
                </span>
              </div>
              <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      {poll.voterCount !== null ? (
        <p className="text-sm text-muted-foreground">
          {t('polls.results.voters', { count: poll.voterCount })}
        </p>
      ) : null}
    </div>
  );
}

/** Who chose what, for a named poll and only for those the server lets see names. */
function NamedResults({ poll }: { poll: Poll }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  return (
    <ResponsiveDialog
      title={t('polls.results.namesTitle')}
      description={text(poll.question)}
      trigger={
        <Button type="button" variant="outline" className="self-start">
          <UsersIcon aria-hidden="true" />
          {t('polls.results.names')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {poll.options.map((option) => (
          <section key={option.id} className="flex flex-col gap-1">
            <h3 className="font-sans text-sm font-bold">
              {text(option.label)} ({option.voters?.length ?? 0})
            </h3>
            {option.voters && option.voters.length > 0 ? (
              <ul className="list-inside list-disc text-sm">
                {option.voters.map((voter) => (
                  <li key={voter.userId}>{text(voter.displayName)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('polls.results.nobody')}</p>
            )}
          </section>
        ))}
      </div>
    </ResponsiveDialog>
  );
}

/** Radio buttons for one answer, checkboxes for several (up to the poll's limit), and a submit button. */
function VoteForm({ poll, questionId }: { poll: Poll; questionId: string }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const vote = useVote();
  const [choices, setChoices] = useState<ID[]>(poll.myChoices);
  const groupId = useId();
  const max = poll.kind === 'single' ? 1 : (poll.maxChoices ?? poll.options.length);
  const voted = poll.myChoices.length > 0;
  const unchanged =
    choices.length === poll.myChoices.length && choices.every((c) => poll.myChoices.includes(c));

  const submit = () =>
    vote.mutate(
      { pollId: poll.id, optionIds: choices },
      {
        onSuccess: () => toast.success(t('polls.vote.saved')),
        onError: (caught) => {
          const { key, params } = errorMessageKey(caught);
          toast.error(t(key, params));
        },
      },
    );

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p id={`${groupId}-hint`} className="text-sm text-muted-foreground">
        {poll.kind === 'single'
          ? t('polls.vote.chooseOne')
          : t('polls.vote.chooseUpTo', { count: max })}
      </p>
      {poll.kind === 'single' ? (
        <RadioGroup
          aria-labelledby={questionId}
          aria-describedby={`${groupId}-hint`}
          value={choices[0] ?? ''}
          onValueChange={(value) => setChoices([value])}
          className="flex flex-col gap-2"
        >
          {poll.options.map((option) => (
            <div key={option.id} className="flex items-center gap-2">
              <RadioGroupItem id={`${groupId}-${option.id}`} value={option.id} />
              <Label htmlFor={`${groupId}-${option.id}`} className="font-normal">
                {text(option.label)}
              </Label>
            </div>
          ))}
        </RadioGroup>
      ) : (
        <div
          role="group"
          aria-labelledby={questionId}
          aria-describedby={`${groupId}-hint`}
          className="flex flex-col gap-2"
        >
          {poll.options.map((option) => {
            const checked = choices.includes(option.id);
            return (
              <div key={option.id} className="flex items-center gap-2">
                <Checkbox
                  id={`${groupId}-${option.id}`}
                  checked={checked}
                  disabled={!checked && choices.length >= max}
                  onCheckedChange={(next) =>
                    setChoices((current) =>
                      next === true
                        ? [...current, option.id]
                        : current.filter((id) => id !== option.id),
                    )
                  }
                />
                <Label htmlFor={`${groupId}-${option.id}`} className="font-normal">
                  {text(option.label)}
                </Label>
              </div>
            );
          })}
        </div>
      )}
      <Button
        type="submit"
        className="self-start"
        disabled={vote.isPending || choices.length === 0 || unchanged}
      >
        {vote.isPending ? <Spinner aria-hidden="true" /> : <VoteIcon aria-hidden="true" />}
        {voted ? t('polls.vote.change') : t('polls.vote.submit')}
      </Button>
    </form>
  );
}

/**
 * The poll of a post or an event (M2j.3): the question, when it closes, the vote while it is open,
 * and the results once the server shows them (after voting, and for everyone after it closes).
 */
export function PollView({ target, targetId }: { target: PollTarget; targetId: ID }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const { dateTime } = useFormatters();
  const questionId = useId();
  const query = usePoll(target, targetId);
  const poll = query.data;
  if (!poll) return null;

  const closedAt = poll.closedEarlyAt ?? poll.closesAt;
  const showResults = poll.options.some((option) => option.count !== null);

  return (
    <Section title={t('polls.editor.title')} headingLevel={2}>
      <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
        <div className="flex flex-col gap-1">
          <p id={questionId} className="font-heading text-lg">
            {text(poll.question)}
          </p>
          <p className="text-sm text-muted-foreground">
            {poll.closed
              ? t('polls.vote.closedAt', { date: dateTime(closedAt) })
              : t('polls.vote.closesAt', { date: dateTime(closedAt) })}
            {' · '}
            {poll.results === 'anonymous'
              ? t('polls.vote.anonymousNote')
              : t('polls.vote.namedNote')}
          </p>
        </div>
        {poll.canVote && !poll.closed ? (
          <VoteForm key={poll.myChoices.join(',')} poll={poll} questionId={questionId} />
        ) : null}
        {showResults ? (
          <PollResults poll={poll} />
        ) : (
          <p className="text-sm text-muted-foreground">{t('polls.vote.resultsAfter')}</p>
        )}
        {poll.canSeeNames && poll.results === 'named' && showResults ? (
          <NamedResults poll={poll} />
        ) : null}
      </div>
    </Section>
  );
}
