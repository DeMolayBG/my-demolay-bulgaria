import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { FormErrorAlert, TextField } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useSetSupportEmail, useSupportEmail } from '@/data/hooks';

import { supportEmailSchema, type SupportEmailValues } from './faqView';

/** The support address shown in the answers; empty leaves the "or at …" clause out. */
export function SupportEmailField() {
  const { t } = useTranslation();
  const current = useSupportEmail();
  const save = useSetSupportEmail();
  const form = useForm<SupportEmailValues>({
    resolver: zodResolver(supportEmailSchema),
    defaultValues: { email: '' },
  });
  const { reset } = form;
  useEffect(() => {
    if (current.data !== undefined) reset({ email: current.data });
  }, [current.data, reset]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await save.mutateAsync(values.email);
      toast.success(t('faq.email.saved'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      form.setError('email', { type: 'server', message: t(key, params) });
    }
  });

  return (
    <Form {...form}>
      <form
        onSubmit={(event) => void onSubmit(event)}
        noValidate
        className="flex flex-col gap-3 rounded-lg border p-4"
      >
        <FormErrorAlert message={form.formState.errors.root?.message} />
        <TextField
          control={form.control}
          name="email"
          inputProps={{ type: 'email', autoComplete: 'email' }}
          label={t('faq.email.label')}
          description={t('faq.email.description')}
        />
        <Button type="submit" variant="outline" className="self-start" disabled={save.isPending}>
          {save.isPending ? <Spinner aria-hidden="true" /> : null}
          {t('faq.email.save')}
        </Button>
      </form>
    </Form>
  );
}
