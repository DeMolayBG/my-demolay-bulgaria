import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCan, useSubject } from '@/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import {
  useDecideObligatoryDayIdea,
  useMyObligatoryDayIdeas,
  useObligatoryDayIdeaQueue,
  useProposeObligatoryDayIdea,
} from '@/data/hooks';
import { OBLIGATORY_GUIDE_LIMITS, type ObligatoryDayId, type ObligatoryDayIdea } from '@/domain';
import { useFormatters } from '@/i18n/public';

const NATIONAL = { chapterId: null, level: 'national' } as const;

/** Any active person proposes an idea for the day (20260101985110); parents are addressed with вие. */
function ProposeForm({ day }: { day: ObligatoryDayId }) {
  const { t } = useTranslation();
  const id = useId();
  const subject = useSubject();
  const voice = subject?.memberType === 'parent' ? { context: 'parent' } : {};
  const propose = useProposeObligatoryDayIdea();
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const trimmed = body.trim();
  const valid = trimmed.length >= 1 && trimmed.length <= OBLIGATORY_GUIDE_LIMITS.idea;

  const submit = async () => {
    if (!valid || propose.isPending) return;
    setError(null);
    try {
      await propose.mutateAsync({ day, body: trimmed });
      setBody('');
      toast.success(t('obligatoryDays.ideas.sent', voice));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Label htmlFor={`${id}-body`}>{t('obligatoryDays.ideas.label', voice)}</Label>
      <Textarea
        id={`${id}-body`}
        rows={2}
        value={body}
        maxLength={OBLIGATORY_GUIDE_LIMITS.idea}
        aria-describedby={`${id}-hint`}
        onChange={(event) => setBody(event.target.value)}
      />
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {t('obligatoryDays.ideas.hint', { chars: OBLIGATORY_GUIDE_LIMITS.idea })}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={!valid || propose.isPending}
      >
        {t('obligatoryDays.ideas.send')}
      </Button>
    </form>
  );
}

/** The caller's own proposals for the day, with their outcome. */
function MyIdeas({ day }: { day: ObligatoryDayId }) {
  const { t } = useTranslation();
  const mine = useMyObligatoryDayIdeas();
  const items = (mine.data ?? []).filter((idea) => idea.day === day);
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="font-medium">{t('obligatoryDays.ideas.mine')}</p>
      <ul className="flex flex-col gap-1">
        {items.map((idea) => (
          <li key={idea.id} className="text-muted-foreground">
            <span>{idea.body}</span>{' '}
            <span className="font-medium text-foreground">
              ({t(`obligatoryDays.ideas.status.${idea.status}`)})
            </span>
            {idea.reason ? (
              <span className="block text-sm">
                {t('obligatoryDays.ideas.reason', { reason: idea.reason })}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

type Mode = { kind: 'approve'; bg: string; en: string } | { kind: 'reject'; reason: string };

/** One pending proposal in an editor's queue: approve (with both wordings) or reject (optional reason). */
function QueueItem({ idea }: { idea: ObligatoryDayIdea }) {
  const { t } = useTranslation();
  const { date } = useFormatters();
  const id = useId();
  const decide = useDecideObligatoryDayIdea();
  const [mode, setMode] = useState<Mode | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!mode) return;
    setError(null);
    try {
      if (mode.kind === 'approve') {
        await decide.mutateAsync({
          id: idea.id,
          decision: { kind: 'approve', bg: mode.bg, en: mode.en },
        });
        toast.success(t('obligatoryDays.ideas.approved'));
      } else {
        await decide.mutateAsync({
          id: idea.id,
          decision: { kind: 'reject', reason: mode.reason },
        });
        toast.success(t('obligatoryDays.ideas.rejected'));
      }
      setMode(null);
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <li className="flex flex-col gap-2 rounded-lg border p-3">
      <p>{idea.body}</p>
      <p className="text-sm text-muted-foreground">
        {t('obligatoryDays.ideas.proposedBy', {
          name: idea.proposer?.displayName ?? t('obligatoryDays.ideas.formerMember'),
          date: date(idea.createdAt),
        })}
      </p>
      {mode === null ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => setMode({ kind: 'approve', bg: idea.body, en: idea.body })}
          >
            {t('obligatoryDays.ideas.approve')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setMode({ kind: 'reject', reason: '' })}
          >
            {t('obligatoryDays.ideas.reject')}
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-2"
          aria-label={
            mode.kind === 'approve'
              ? t('obligatoryDays.ideas.approveTitle')
              : t('obligatoryDays.ideas.rejectTitle')
          }
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {mode.kind === 'approve' ? (
            (['bg', 'en'] as const).map((lang) => (
              <div key={lang} className="flex flex-col gap-1">
                <Label htmlFor={`${id}-${lang}`}>{t(`obligatoryDays.ideas.wording_${lang}`)}</Label>
                <Input
                  id={`${id}-${lang}`}
                  value={mode[lang]}
                  maxLength={OBLIGATORY_GUIDE_LIMITS.idea}
                  onChange={(event) => setMode({ ...mode, [lang]: event.target.value })}
                />
              </div>
            ))
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${id}-reason`}>{t('obligatoryDays.ideas.reasonLabel')}</Label>
              <Input
                id={`${id}-reason`}
                value={mode.reason}
                maxLength={OBLIGATORY_GUIDE_LIMITS.reason}
                onChange={(event) => setMode({ kind: 'reject', reason: event.target.value })}
              />
            </div>
          )}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={decide.isPending}>
              {mode.kind === 'approve'
                ? t('obligatoryDays.ideas.confirmApprove')
                : t('obligatoryDays.ideas.confirmReject')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setMode(null)}>
              {t('obligatoryDays.guide.cancel')}
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

/** Editors (obligatory_day.manage): the day's pending proposals. */
function Queue({ day }: { day: ObligatoryDayId }) {
  const { t } = useTranslation();
  const queue = useObligatoryDayIdeaQueue();
  const items = (queue.data ?? []).filter((idea) => idea.day === day);
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium">{t('obligatoryDays.ideas.queueTitle', { count: items.length })}</p>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t('obligatoryDays.ideas.queueEmpty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((idea) => (
            <QueueItem key={idea.id} idea={idea} />
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Ideas for one obligatory day (owner, 2026-12-29): anyone proposes; the EO, the national staff and
 * system administrators approve or reject. An approved idea joins the day's guidance.
 */
export function ObligatoryDayIdeas({ day }: { day: ObligatoryDayId }) {
  const { t } = useTranslation();
  const canDecide = useCan('obligatory_day.manage', NATIONAL);
  return (
    <section className="flex flex-col gap-3" aria-label={t('obligatoryDays.ideas.title')}>
      <h3 className="font-sans text-sm font-bold">{t('obligatoryDays.ideas.title')}</h3>
      <ProposeForm day={day} />
      <MyIdeas day={day} />
      {canDecide ? <Queue day={day} /> : null}
    </section>
  );
}
