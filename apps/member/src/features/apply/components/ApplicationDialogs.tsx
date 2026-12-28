import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';

import {
  applyServerErrors,
  FormErrorAlert,
  InfoNotice,
  ResponsiveDialog,
  SelectField,
  TextField,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey } from '@/data/errors';
import { useMinutesList } from '@/data/hooks';
import type { ID } from '@/domain';
import { toSofiaDateKey } from '@/i18n/format';
import { useFormatters } from '@/i18n/public';
import { clock } from '@/lib/clock';

const dateSchema = z.object({
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'applyDb.errors.dateRequired'),
});
type DateValues = z.infer<typeof dateSchema>;

interface DateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  label: string;
  hint?: string;
  /** Saves the date; a thrown error lands on the form. */
  onSave: (on: string) => Promise<unknown>;
}

/** One date: a reading, the interview or the initiation. */
export function DateDialog({ open, onOpenChange, title, label, hint, onSave }: DateDialogProps) {
  const { t } = useTranslation();
  const form = useForm<DateValues>({
    resolver: zodResolver(dateSchema),
    defaultValues: { on: toSofiaDateKey(clock.now()) },
  });
  const onSubmit = form.handleSubmit(async ({ on }) => {
    try {
      await onSave(on);
      toast.success(t('apply.detail.saved'));
      onOpenChange(false);
    } catch (caught) {
      if (applyServerErrors(form, caught)) return;
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={hint}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form="application-date-form" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? <Spinner aria-hidden="true" /> : null}
            {t('apply.detail.save')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id="application-date-form"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          <TextField
            control={form.control}
            name="on"
            label={label}
            inputProps={{ type: 'date' }}
            required
          />
        </form>
      </Form>
    </ResponsiveDialog>
  );
}

const ballotSchema = z.object({
  minutesId: z.string().min(1, 'applyDb.errors.minutesNotApproved'),
});
type BallotValues = z.infer<typeof ballotSchema>;

/** Picks the approved minutes of the ballot; the result is read from them by the server. */
export function BallotDialog({
  open,
  onOpenChange,
  chapterId,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chapterId: ID;
  onSave: (minutesId: ID) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const format = useFormatters();
  const minutes = useMinutesList(open ? { chapterId, status: 'approved' } : null);
  const form = useForm<BallotValues>({
    resolver: zodResolver(ballotSchema),
    defaultValues: { minutesId: '' },
  });
  const options = (minutes.data ?? []).map((m) => ({
    value: m.id,
    label: t('apply.detail.minutesOption', {
      number: m.number,
      year: m.year,
      date: format.date(m.meetingDate),
    }),
  }));
  const onSubmit = form.handleSubmit(async ({ minutesId }) => {
    try {
      await onSave(minutesId);
      toast.success(t('apply.detail.saved'));
      onOpenChange(false);
    } catch (caught) {
      if (applyServerErrors(form, caught)) return;
      const { key, params } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, params) });
    }
  });
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('apply.detail.ballotDialog')}
      description={t('apply.detail.ballotHint')}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button
            type="submit"
            form="application-ballot-form"
            disabled={form.formState.isSubmitting || options.length === 0}
          >
            {form.formState.isSubmitting ? <Spinner aria-hidden="true" /> : null}
            {t('apply.detail.save')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id="application-ballot-form"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <FormErrorAlert message={form.formState.errors.root?.message} />
          {minutes.isSuccess && options.length === 0 ? (
            <InfoNotice>{t('apply.detail.noMinutes')}</InfoNotice>
          ) : (
            <SelectField
              control={form.control}
              name="minutesId"
              label={t('apply.detail.minutes')}
              options={options}
              required
            />
          )}
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
