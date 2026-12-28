import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';

import { FormErrorAlert, TextField } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useEuropeCoordinatorEmail, useSetEuropeCoordinatorEmail } from '@/data/hooks';

const coordinatorSchema = z.object({
  email: z.union([z.literal(''), z.email({ error: 'validation.invalidEmail' }).max(254)]),
});
type CoordinatorValues = z.infer<typeof coordinatorSchema>;

/**
 * The DeMolay Europe coordinator's address (setting `europe_coordinator_email`), for system
 * administrators on /abroad. Empty hides the contact button. The server checks system.manage and
 * audits the change without the address.
 */
export function CoordinatorEmailField() {
  const { t } = useTranslation();
  const current = useEuropeCoordinatorEmail();
  const save = useSetEuropeCoordinatorEmail();
  const form = useForm<CoordinatorValues>({
    resolver: zodResolver(coordinatorSchema),
    defaultValues: { email: '' },
  });
  const { reset } = form;
  useEffect(() => {
    if (current.data !== undefined) reset({ email: current.data ?? '' });
  }, [current.data, reset]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const stored = await save.mutateAsync(values.email.trim());
      toast.success(t(stored ? 'abroad.coordinator.saved' : 'abroad.coordinator.cleared'));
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
          inputProps={{ type: 'email', autoComplete: 'off' }}
          label={t('abroad.coordinator.label')}
          description={t('abroad.coordinator.description')}
        />
        <Button type="submit" variant="outline" className="self-start" disabled={save.isPending}>
          {save.isPending ? <Spinner aria-hidden="true" /> : null}
          {t('abroad.coordinator.save')}
        </Button>
      </form>
    </Form>
  );
}
