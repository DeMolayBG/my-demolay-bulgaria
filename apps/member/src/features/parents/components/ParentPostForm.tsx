import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { FilterSelect } from '@/components/common/FilterSelect';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import { useSubmitParentPost } from '@/data/hooks';
import { PARENT_POST_KINDS, PARENT_POST_LIMITS, type ParentPostKind } from '@/domain';

import { postKindLabelKey, validateParentPost } from '../parentsView';

export interface ParentPostFormProps {
  onClose: () => void;
}

/** A parent writes a post (M2g.9): kind, title and text with live counters; it waits for review. */
export function ParentPostForm({ onClose }: ParentPostFormProps) {
  const { t } = useTranslation();
  const ids = useId();
  const submit = useSubmitParentPost();
  const [kind, setKind] = useState<ParentPostKind>('idea');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<{ title?: string; body?: string; form?: string }>({});

  const send = async () => {
    const found = validateParentPost({ title, body });
    setErrors(found);
    if (found.title || found.body) return;
    try {
      await submit.mutateAsync({ kind, title: title.trim(), body: body.trim() });
      toast.success(t('parents.form.sent'));
      onClose();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setErrors({ form: t(key, params) });
    }
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('parents.form.title')}
      description={t('parents.form.description')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button disabled={submit.isPending} onClick={() => void send()}>
            {submit.isPending ? t('parents.form.sending') : t('parents.form.send')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <FilterSelect
          label={t('parents.form.kind')}
          value={kind}
          onValueChange={setKind}
          options={PARENT_POST_KINDS.map((value) => ({ value, label: t(postKindLabelKey(value)) }))}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-title`}>{t('parents.form.titleField')}</Label>
          <Input
            id={`${ids}-title`}
            value={title}
            maxLength={PARENT_POST_LIMITS.titleMax}
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={`${ids}-title-count`}
            onChange={(event) => setTitle(event.target.value)}
          />
          <p id={`${ids}-title-count`} className="text-xs text-muted-foreground" aria-live="polite">
            {t('parents.form.counter', { count: title.length, max: PARENT_POST_LIMITS.titleMax })}
          </p>
          {errors.title ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t(errors.title)}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-body`}>{t('parents.form.body')}</Label>
          <Textarea
            id={`${ids}-body`}
            value={body}
            rows={6}
            maxLength={PARENT_POST_LIMITS.bodyMax}
            aria-invalid={errors.body ? true : undefined}
            aria-describedby={`${ids}-body-count`}
            onChange={(event) => setBody(event.target.value)}
          />
          <p id={`${ids}-body-count`} className="text-xs text-muted-foreground">
            {t('parents.form.counter', { count: body.length, max: PARENT_POST_LIMITS.bodyMax })}
          </p>
          {errors.body ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {t(errors.body)}
            </p>
          ) : null}
        </div>
        {errors.form ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {errors.form}
          </p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
