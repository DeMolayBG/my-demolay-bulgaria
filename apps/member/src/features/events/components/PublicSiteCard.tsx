import { GlobeIcon, InfoIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCan } from '@/auth';
import { eventTarget } from '@/auth/policy';
import { DateTime } from '@/components/common/DateDisplay';
import { ErrorState } from '@/components/common/ErrorState';
import { SectionCard } from '@/components/common/Section';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey, isValidationError } from '@/data/errors';
import { useEventPublicSite, useSetEventPublicSite, type EventPublicState } from '@/data/hooks';
import type { EventView, LocalizedText } from '@/domain';
import { useLocalized } from '@/i18n/public';
import { clock } from '@/lib/clock';
import { cn } from '@/lib/utils';

import { isListedOnSite, type PublicPreviewEvent } from '../publicPreview';
import { PublicEventPreview } from './PublicEventPreview';

const LANGUAGES = ['bg', 'en'] as const;
const PENDING_CLASS = 'aria-disabled:cursor-not-allowed aria-disabled:opacity-55';

function previewOf(event: EventView, city: LocalizedText): PublicPreviewEvent {
  return {
    title: {
      en: event.translations.en?.title ?? '',
      bg: event.translations.bg?.title ?? '',
    },
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    datePrecision: event.datePrecision,
    city,
    scope: event.scope,
    chapterName: event.chapterName,
    obligatoryDay: event.obligatoryDay,
    cancelled: event.status === 'cancelled',
  };
}

function SiteSwitch({ event, state }: { event: EventView; state: EventPublicState }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const save = useSetEventPublicSite(event.id);
  const id = useId();
  // Filled in once: the stored city, else the chapter's (empty for a national event).
  const [city, setCity] = useState(() => ({
    bg: state.city.bg || state.chapterCity.bg || '',
    en: state.city.en || state.chapterCity.en || '',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inputs = useRef<Partial<Record<(typeof LANGUAGES)[number], HTMLInputElement | null>>>({});
  const statusLine = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const first = LANGUAGES.find((lang) => errors[`city.${lang}`]);
    if (first) inputs.current[first]?.focus();
  }, [errors]);

  const listed = isListedOnSite(event, clock.now());
  const canShow = !state.isPublic && listed;
  const blocked = state.blockers.length > 0;
  const shownCity = state.isPublic ? state.city : city;

  const change = (on: boolean) => {
    // The buttons stay focusable while saving (`aria-disabled`), so a second press arrives here.
    if (save.isPending) return;
    setErrors({});
    save.mutate(on ? { on, city } : { on }, {
      onSuccess: () => {
        // The pressed button goes away with the change.
        statusLine.current?.focus();
        toast.success(t(`eventsPublic.toasts.${on ? 'shown' : 'removed'}`));
      },
      onError: (error) => {
        if (isValidationError(error)) setErrors(error.fieldErrors);
        const { key, params } = errorMessageKey(error);
        toast.error(t(key, params));
      },
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    change(true);
  };

  const status = state.isPublic
    ? listed
      ? 'shown'
      : 'over'
    : listed
      ? 'notShown'
      : 'overNotShown';

  return (
    <div className="flex flex-col gap-4">
      <p ref={statusLine} tabIndex={-1} className="font-medium focus-ring">
        {t(`eventsPublic.status.${status}`)}
      </p>
      {state.isPublic && state.approvedBy && state.approvedAt ? (
        <p className="text-sm text-muted-foreground">
          {t('eventsPublic.approvedBy', { name: text(state.approvedBy.displayName) })}{' '}
          <DateTime value={state.approvedAt} format="dateTime" />
        </p>
      ) : null}
      {state.removedByEdit ? (
        <Alert>
          <InfoIcon aria-hidden="true" />
          <AlertDescription>{t('eventsPublic.removedByEdit')}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="font-sans text-sm font-bold">{t('eventsPublic.preview')}</h3>
        <div className="grid gap-3 md:grid-cols-2">
          {LANGUAGES.map((lang) => (
            <PublicEventPreview key={lang} lang={lang} event={previewOf(event, shownCity)} />
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{t('eventsPublic.previewHint')}</p>
      </div>

      {canShow ? (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            {LANGUAGES.map((lang) => {
              const field = `${id}-${lang}`;
              const error = errors[`city.${lang}`];
              return (
                <div key={lang} className="flex min-w-0 flex-col gap-1.5">
                  <Label htmlFor={field}>{t(`eventsPublic.city.${lang}`)}</Label>
                  <Input
                    ref={(node) => {
                      inputs.current[lang] = node;
                    }}
                    id={field}
                    lang={lang}
                    value={city[lang]}
                    maxLength={80}
                    disabled={blocked}
                    aria-invalid={!!error}
                    aria-describedby={error ? `${field}-error` : undefined}
                    onChange={(e) => setCity((current) => ({ ...current, [lang]: e.target.value }))}
                  />
                  {error ? (
                    <p id={`${field}-error`} className="text-sm text-destructive">
                      {t(error)}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
          {blocked ? (
            <div id={`${id}-blockers`} className="flex flex-col gap-1 text-sm">
              <p className="font-bold">{t('eventsPublic.missing')}</p>
              <ul className="list-disc pl-5">
                {state.blockers.map((blocker) => (
                  <li key={blocker}>{t(`eventsPublicDb.errors.${blocker}`)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <Button
            type="submit"
            className={cn('w-full sm:w-auto sm:self-start', PENDING_CLASS)}
            disabled={blocked}
            aria-disabled={save.isPending || undefined}
            aria-describedby={blocked ? `${id}-blockers` : undefined}
          >
            {save.isPending ? <Spinner aria-hidden="true" /> : <GlobeIcon aria-hidden="true" />}
            {t('eventsPublic.show')}
          </Button>
        </form>
      ) : null}

      {state.isPublic ? (
        <Button
          type="button"
          variant="outline"
          className={cn('w-full sm:w-auto sm:self-start', PENDING_CLASS)}
          aria-disabled={save.isPending || undefined}
          onClick={() => change(false)}
        >
          {save.isPending ? <Spinner aria-hidden="true" /> : null}
          {t('eventsPublic.remove')}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * "Public site" (M5.10), for people who may approve the event: what the public website will show of
 * it, its city, and the switch. The server re-checks everything.
 */
export function PublicSiteCard({ event }: { event: EventView }) {
  const { t } = useTranslation();
  const mayApprove = useCan('event.approve', eventTarget(event));
  const query = useEventPublicSite(event.id, mayApprove);

  if (!mayApprove || query.isPending) return null;
  return (
    <SectionCard
      title={t('eventsPublic.title')}
      description={t('eventsPublic.description')}
      headingLevel={2}
    >
      {query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
        />
      ) : query.data.canChange ? (
        <SiteSwitch key={event.id} event={event} state={query.data} />
      ) : null}
    </SectionCard>
  );
}
