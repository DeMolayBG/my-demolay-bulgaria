import { SendIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { FormErrorAlert } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';

import { MESSAGE_MAX, validBody } from '../chatView';

export interface ComposerProps {
  /** Why the composer is disabled (shown in place of the hint), or null when the person may write. */
  disabledReason: React.ReactNode | null;
  onSend: (body: string) => Promise<unknown>;
  pending: boolean;
}

const enterSends = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/**
 * The message box: multi-line, a live counter to 2000, Enter sends on a desktop (Shift and Enter
 * add a line), a Send button everywhere. A failed send keeps the text and shows why.
 */
export function Composer({ disabledReason, onSend, pending }: ComposerProps) {
  const { t } = useTranslation();
  const id = useId();
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const disabled = disabledReason !== null;
  const canSend = !disabled && !pending && validBody(body);

  const submit = async () => {
    if (!canSend) return;
    setError(null);
    try {
      await onSend(body.trim());
      setBody('');
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(
        key === 'chatDb.errors.muted' && params.until === undefined
          ? t('chat.thread.mutedNow')
          : t(key, params),
      );
    }
  };

  return (
    <form
      className="flex flex-col gap-2 border-t bg-background p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      noValidate
    >
      <FormErrorAlert message={error ?? undefined} />
      <label htmlFor={`${id}-body`} className="sr-only">
        {t('chat.composer.label')}
      </label>
      <div className="flex items-end gap-2">
        <Textarea
          id={`${id}-body`}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && enterSends()) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={t('chat.composer.placeholder')}
          maxLength={MESSAGE_MAX}
          rows={2}
          disabled={disabled}
          aria-describedby={`${id}-hint ${id}-counter`}
          className="max-h-40 min-h-11 flex-1 resize-y"
        />
        <Button type="submit" disabled={!canSend} className="min-h-11 min-w-11">
          {pending ? <Spinner aria-hidden="true" /> : <SendIcon aria-hidden="true" />}
          <span className="sr-only sm:not-sr-only">{t('chat.composer.send')}</span>
        </Button>
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
        <span id={`${id}-hint`}>
          {disabledReason ?? (
            <>
              {t('chat.composer.plainText')}{' '}
              <span className="hidden [@media(hover:hover)]:inline">
                {t('chat.composer.enterHint')}
              </span>
            </>
          )}
        </span>
        <span id={`${id}-counter`}>
          {t('chat.composer.counter', { count: body.length, max: MESSAGE_MAX })}
        </span>
      </div>
    </form>
  );
}
