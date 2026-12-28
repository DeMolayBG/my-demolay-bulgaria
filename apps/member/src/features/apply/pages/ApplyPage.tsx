import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import {
  CheckboxField,
  ErrorState,
  FormErrorAlert,
  InfoNotice,
  SelectField,
  SuccessCheck,
  TextareaField,
  TextField,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { Spinner } from '@/components/ui/spinner';
import { errorMessageKey, isValidationError } from '@/data/errors';
import { useApplyChapters, useApplyFormToken, useSubmitApplication } from '@/data/hooks';
import { HumanCheck } from '@/features/auth/components/HumanCheck';
import { AuthLayout } from '@/features/auth/components/AuthLayout';
import { useLocalized } from '@/i18n/public';

import {
  applyFormSchema,
  emptyApplyForm,
  fieldOf,
  toSubmitInput,
  type ApplyFormOutput,
  type ApplyFormValues,
} from '../applyForm';

const PARENT_STATUS_OPTIONS = ['mason', 'senior_demolay', 'both', 'neither', 'unknown'] as const;

/**
 * The public membership application (M2h.10), open to everyone at /apply. The form token is taken
 * when the form opens; the server refuses an answer faster than a person fills it, a filled
 * honeypot, and (with a site key) a failed Turnstile check.
 */
export default function ApplyPage() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const [params] = useSearchParams();
  const chapters = useApplyChapters();
  const token = useApplyFormToken();
  const submit = useSubmitApplication();
  const [reference, setReference] = useState<string | null>(null);
  const [human, setHuman] = useState<string | null>(null);
  const [humanReset, setHumanReset] = useState(0);
  const preset =
    chapters.data?.find((c) => c.slug === params.get('chapter') || c.id === params.get('chapter'))
      ?.id ?? '';
  const form = useForm<ApplyFormValues, unknown, ApplyFormOutput>({
    resolver: zodResolver(applyFormSchema),
    values: emptyApplyForm(preset),
    resetOptions: { keepDirtyValues: true },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    if (!token.data) return;
    try {
      const answer = await submit.mutateAsync({
        input: toSubmitInput(values),
        guard: {
          token: token.data,
          website: values.website,
          ...(human && { turnstileToken: human }),
        },
      });
      setReference(answer.reference);
    } catch (caught) {
      setHumanReset((n) => n + 1);
      if (isValidationError(caught)) {
        let first: keyof ApplyFormValues | null = null;
        for (const [field, key] of Object.entries(caught.fieldErrors)) {
          const target = fieldOf(field);
          if (!target) continue;
          form.setError(target, { type: 'server', message: key });
          first ??= target;
        }
        if (caught.formErrorKey) {
          form.setError('root', { type: 'server', message: caught.formErrorKey });
        }
        if (first) form.setFocus(first);
        return;
      }
      const { key, params: messageParams } = errorMessageKey(caught);
      form.setError('root', { type: 'server', message: t(key, messageParams) });
    }
  });

  if (reference) {
    return (
      <AuthLayout>
        <h1 className="mb-4 text-3xl" data-page-heading="" tabIndex={-1}>
          {t('apply.form.doneTitle')}
        </h1>
        <SuccessCheck size="md">{t('apply.form.doneBody')}</SuccessCheck>
        <p className="my-6 text-center font-mono text-2xl tracking-widest" data-testid="reference">
          {reference}
        </p>
        <Button
          variant="outline"
          className="w-full"
          onClick={() => {
            form.reset(emptyApplyForm(preset));
            setReference(null);
            void token.refetch();
          }}
        >
          {t('apply.form.doneAgain')}
        </Button>
      </AuthLayout>
    );
  }

  const failed = chapters.isError || token.isError;
  const chapterOptions = (chapters.data ?? []).map((c) => ({
    value: c.id,
    label: text(c.name),
  }));
  const section = (key: string) => (
    <h2 className="mt-4 text-lg font-semibold">{t(`apply.form.sections.${key}`)}</h2>
  );

  return (
    <AuthLayout>
      <h1 className="mb-2 text-3xl" data-page-heading="" tabIndex={-1}>
        {t('apply.form.title')}
      </h1>
      <p className="mb-2 text-muted-foreground">{t('apply.form.intro')}</p>
      <InfoNotice className="mb-6">{t('apply.form.confidential')}</InfoNotice>
      {failed ? (
        <ErrorState
          error={chapters.error ?? token.error}
          title={t('apply.form.loadFailed')}
          onRetry={() => {
            void chapters.refetch();
            void token.refetch();
          }}
        />
      ) : (
        <Form {...form}>
          <form
            onSubmit={(event) => void onSubmit(event)}
            noValidate
            className="flex flex-col gap-4"
            aria-label={t('apply.form.title')}
          >
            <FormErrorAlert message={form.formState.errors.root?.message} />
            {section('chapter')}
            <SelectField
              control={form.control}
              name="chapterId"
              label={t('apply.form.chapter')}
              placeholder={t('apply.form.chapterPlaceholder')}
              options={chapterOptions}
              required
            />
            <SelectField
              control={form.control}
              name="submittedBy"
              label={t('apply.form.submittedBy')}
              options={[
                { value: 'applicant', label: t('apply.form.submittedByApplicant') },
                { value: 'parent', label: t('apply.form.submittedByParent') },
              ]}
              required
            />

            {section('applicant')}
            <TextField
              control={form.control}
              name="firstNameEn"
              label={t('apply.form.firstNameEn')}
              required
            />
            <TextField
              control={form.control}
              name="middleNameEn"
              label={t('apply.form.middleNameEn')}
              optional
            />
            <TextField
              control={form.control}
              name="lastNameEn"
              label={t('apply.form.lastNameEn')}
              required
            />
            <TextField
              control={form.control}
              name="firstNameBg"
              label={t('apply.form.firstNameBg')}
              optional
            />
            <TextField
              control={form.control}
              name="lastNameBg"
              label={t('apply.form.lastNameBg')}
              optional
            />
            <TextField
              control={form.control}
              name="birthDate"
              label={t('apply.form.birthDate')}
              description={t('apply.form.birthDateHint')}
              inputProps={{ type: 'date' }}
              required
            />

            {section('contact')}
            <p className="text-sm text-muted-foreground">{t('apply.form.contactHint')}</p>
            <TextField
              control={form.control}
              name="email"
              label={t('apply.form.email')}
              inputProps={{ type: 'email', autoComplete: 'email' }}
              optional
            />
            <TextField
              control={form.control}
              name="phone"
              label={t('apply.form.phone')}
              inputProps={{ type: 'tel', autoComplete: 'tel' }}
              optional
            />
            <TextField control={form.control} name="city" label={t('apply.form.city')} optional />

            {section('parent')}
            <p className="text-sm text-muted-foreground">{t('apply.form.parentHint')}</p>
            <TextField
              control={form.control}
              name="parentName"
              label={t('apply.form.parentName')}
              optional
            />
            <TextField
              control={form.control}
              name="parentRelation"
              label={t('apply.form.parentRelation')}
              optional
            />
            <TextField
              control={form.control}
              name="parentEmail"
              label={t('apply.form.parentEmail')}
              inputProps={{ type: 'email' }}
              optional
            />
            <TextField
              control={form.control}
              name="parentPhone"
              label={t('apply.form.parentPhone')}
              inputProps={{ type: 'tel' }}
              optional
            />
            <SelectField
              control={form.control}
              name="parentStatus"
              label={t('apply.form.parentStatus')}
              options={PARENT_STATUS_OPTIONS.map((value) => ({
                value,
                label: t(`apply.form.parentStatuses.${value}`),
              }))}
              optional
            />
            <CheckboxField
              control={form.control}
              name="parentConsent"
              label={t('apply.form.parentConsent')}
            />

            {section('about')}
            <TextField
              control={form.control}
              name="schoolName"
              label={t('apply.form.schoolName')}
              optional
            />
            <TextField
              control={form.control}
              name="schoolGrade"
              label={t('apply.form.schoolGrade')}
              optional
            />
            <TextareaField
              control={form.control}
              name="interests"
              label={t('apply.form.interests')}
              optional
              rows={3}
            />
            <TextField
              control={form.control}
              name="howHeard"
              label={t('apply.form.howHeard')}
              optional
            />

            {section('answers')}
            <TextareaField
              control={form.control}
              name="beliefAnswer"
              label={t('apply.form.beliefAnswer')}
              description={t('apply.form.beliefHint')}
              required
              rows={3}
            />
            <TextField
              control={form.control}
              name="sponsor1"
              label={t('apply.form.sponsor1')}
              description={t('apply.form.sponsorHint')}
              required
            />
            <TextField
              control={form.control}
              name="sponsor2"
              label={t('apply.form.sponsor2')}
              optional
            />
            <TextField
              control={form.control}
              name="sponsor3"
              label={t('apply.form.sponsor3')}
              optional
            />
            <TextField
              control={form.control}
              name="sponsorLodge"
              label={t('apply.form.sponsorLodge')}
              optional
            />
            <TextareaField
              control={form.control}
              name="relatives"
              label={t('apply.form.relatives')}
              description={t('apply.form.relativesHint')}
              optional
              rows={3}
            />

            {section('privacy')}
            <CheckboxField
              control={form.control}
              name="privacyAccepted"
              label={t('apply.form.privacyAccepted')}
              description={t('apply.form.privacyHint')}
            />
            {/* The honeypot: hidden from people and from assistive technology. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label>
                {t('apply.form.website')}
                <input tabIndex={-1} autoComplete="off" {...form.register('website')} />
              </label>
            </div>
            <HumanCheck onToken={setHuman} resetSignal={humanReset} />
            <Button
              type="submit"
              size="lg"
              disabled={submit.isPending || !token.data || chapters.isPending}
            >
              {submit.isPending ? <Spinner aria-hidden="true" /> : null}
              {submit.isPending ? t('apply.form.sending') : t('apply.form.submit')}
            </Button>
          </form>
        </Form>
      )}
    </AuthLayout>
  );
}
