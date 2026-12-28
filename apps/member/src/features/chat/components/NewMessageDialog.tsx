import { MessageSquarePlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSubject } from '@/auth';
import { FormErrorAlert, ResponsiveDialog, SearchInput } from '@/components/common';
import { Button } from '@/components/ui/button';
import { errorMessageKey } from '@/data/errors';
import { useChatPeople, useStartDirect } from '@/data/hooks';
import type { ID, PersonRef } from '@/domain';
import { useLocalized } from '@/i18n/public';

export interface NewMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called with the opened (or created) conversation. */
  onOpened: (conversationId: ID) => void;
}

/**
 * "New message": a name search over the people the caller may write to. The repository applies the
 * rule table (and a block, which is never revealed), so nobody the rules forbid is ever offered.
 */
export function NewMessageDialog({ open, onOpenChange, onOpened }: NewMessageDialogProps) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const subject = useSubject();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const people = useChatPeople(query);
  const start = useStartDirect();
  const searching = query.trim().length >= 2;

  const close = (next: boolean) => {
    if (!next) {
      setQuery('');
      setError(null);
    }
    onOpenChange(next);
  };

  const write = async (person: PersonRef) => {
    setError(null);
    try {
      const conversation = await start.mutateAsync(person.id);
      close(false);
      onOpened(conversation.id);
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title={t('chat.newDialog.title')}
      description={
        subject?.memberType === 'parent'
          ? t('chat.newDialog.parentHint')
          : t('chat.newDialog.description')
      }
      footer={
        <Button variant="outline" onClick={() => close(false)}>
          {t('common.actions.cancel')}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <FormErrorAlert message={error ?? undefined} />
        <SearchInput
          value={query}
          onChange={setQuery}
          label={t('chat.newDialog.search')}
          showLabel
          placeholder={t('chat.newDialog.hint')}
        />
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {!searching
            ? t('chat.newDialog.hint')
            : people.data
              ? people.data.length === 0
                ? t('chat.newDialog.none')
                : t('chat.newDialog.results', { count: people.data.length })
              : ''}
        </p>
        {searching && people.data && people.data.length > 0 ? (
          <ul className="flex flex-col gap-1">
            {people.data.map((person) => {
              const name = text(person.displayName);
              return (
                <li key={person.id}>
                  <Button
                    variant="ghost"
                    className="min-h-11 w-full justify-start"
                    disabled={start.isPending}
                    onClick={() => void write(person)}
                    aria-label={t('chat.newDialog.write', { name })}
                  >
                    <MessageSquarePlusIcon aria-hidden="true" />
                    {name}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
