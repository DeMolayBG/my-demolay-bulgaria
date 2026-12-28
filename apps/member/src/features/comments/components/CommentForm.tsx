import { SendIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useSubject } from '@/auth';
import { FormErrorAlert } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import { useAddComment } from '@/data/hooks';
import { COMMENT_MAX, type CommentSubjectType, type ID } from '@/domain';

import { validComment } from '../commentsView';

export interface CommentFormProps {
  subjectType: CommentSubjectType;
  subjectId: ID;
}

/**
 * A new comment: plain text with a live counter to 1000 and the visibility notice. A failed post keeps
 * the text and shows why.
 */
export function CommentForm({ subjectType, subjectId }: CommentFormProps) {
  const { t } = useTranslation();
  const id = useId();
  const subject = useSubject();
  const voice = subject?.memberType === 'parent' ? { context: 'parent' } : {};
  const add = useAddComment(subjectType, subjectId);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const canSubmit = !add.isPending && validComment(body);

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    try {
      await add.mutateAsync(body.trim());
      setBody('');
      toast.success(t('comments.form.posted'));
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
      noValidate
    >
      <FormErrorAlert message={error ?? undefined} />
      <label htmlFor={`${id}-body`} className="font-medium">
        {t('comments.form.label', voice)}
      </label>
      <p id={`${id}-notice`} className="text-sm text-muted-foreground">
        {t('comments.form.notice', voice)}
      </p>
      <Textarea
        id={`${id}-body`}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        maxLength={COMMENT_MAX}
        rows={3}
        aria-describedby={`${id}-notice ${id}-counter`}
        className="min-h-20 resize-y"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${id}-counter`} className="text-xs text-muted-foreground">
          {t('comments.form.counter', { count: body.length, max: COMMENT_MAX })}
        </span>
        <Button type="submit" disabled={!canSubmit} className="min-h-11">
          {add.isPending ? <Spinner aria-hidden="true" /> : <SendIcon aria-hidden="true" />}
          {t('comments.form.submit')}
        </Button>
      </div>
    </form>
  );
}
