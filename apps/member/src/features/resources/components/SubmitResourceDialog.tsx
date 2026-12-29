import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCan, useSubject } from '@/auth';
import { FilterSelect } from '@/components/common/FilterSelect';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey, isValidationError } from '@/data/errors';
import { useSubmitResource } from '@/data/hooks';
import {
  LIBRARY_BYLAWS_CATEGORY,
  LIBRARY_MEMBER_CATEGORIES,
  RESOURCE_LANGUAGES,
  type ResourceCategory,
  type ResourceLanguage,
} from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { libraryKindOf, needsSubmitConsent } from '@/domain/rules/resources';
import { labelKeys } from '@/i18n/labels';
import { useLocale } from '@/i18n/public';

import { prepareSubmitFile, SUBMIT_ACCEPT, submitFileTypeOf } from '../submitForm';

export interface SubmitResourceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fixed for a parent (the parents' section, M2g.9); otherwise the member picks one of four. */
  fixedCategory?: ResourceCategory;
  /** The category chosen first (the chapter page opens the dialog on the by-laws). */
  initialCategory?: ResourceCategory;
}

/**
 * A member sends one file to the library for review (M2g.5). Pictures are re-encoded on the device
 * without location and camera data, and a video loses the place where it was filmed, before the
 * upload; a video that cannot be proven clean is refused here. Images and video need the consent
 * tick (Decision 8). Nothing from the file name is logged.
 */
export function SubmitResourceDialog({
  open,
  onOpenChange,
  fixedCategory,
  initialCategory,
}: SubmitResourceDialogProps) {
  const { t } = useTranslation();
  const subject = useSubject();
  // The chapter's by-laws: the people who answer "About your chapter", for their own chapter (the server re-checks).
  const mayBylaws = useCan('chapter.setup.answer', { chapterId: subject?.homeChapterId ?? '' });
  const { lang } = useLocale();
  const ids = useId();
  const submit = useSubmitResource();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const categories: readonly ResourceCategory[] = fixedCategory
    ? [fixedCategory]
    : mayBylaws
      ? [...LIBRARY_MEMBER_CATEGORIES, LIBRARY_BYLAWS_CATEGORY]
      : LIBRARY_MEMBER_CATEGORIES;
  // A category the caller may not use (a library filter such as Policies) falls back to the first one offered.
  const [category, setCategory] = useState<ResourceCategory>(
    initialCategory && categories.includes(initialCategory)
      ? initialCategory
      : (categories[0] ?? 'events'),
  );
  const [language, setLanguage] = useState<ResourceLanguage>(lang);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'preparing' | 'sending'>('idle');
  const [error, setError] = useState<string | null>(null);

  const fileType = file ? submitFileTypeOf(file.name) : null;
  const kind = fileType ? libraryKindOf(fileType) : null;
  const needsConsent = fileType ? needsSubmitConsent(fileType) : false;

  const reset = () => {
    setFile(null);
    setTitle('');
    setDescription('');
    setConsent(false);
    setError(null);
    setBusy('idle');
  };

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const send = async () => {
    setError(null);
    if (!file) return setError(t('library.dialog.noFile'));
    if (!title.trim()) return setError(t('library.dialog.noTitle'));
    try {
      setBusy('preparing');
      const prepared = await prepareSubmitFile(file);
      if (!prepared.ok) {
        setBusy('idle');
        return setError(t(prepared.errorKey));
      }
      setBusy('sending');
      const other = lang === 'en' ? 'bg' : 'en';
      await submit.mutateAsync({
        input: {
          translations: {
            [lang]: { title: title.trim(), description: description.trim() },
            [other]: { title: '', description: '' },
          },
          category,
          language,
          version: '1.0',
          consent,
        },
        file: prepared.file,
      });
      toast.success(t('library.dialog.sent'));
      close(false);
    } catch (caught) {
      setBusy('idle');
      if (isValidationError(caught)) {
        const first = Object.values(caught.fieldErrors)[0];
        setError(first ? t(first) : t(errorMessageKey(caught).key));
      } else {
        const { key, params } = errorMessageKey(caught);
        setError(t(key, params));
      }
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      size="lg"
      title={t(
        fixedCategory === 'parents' ? 'library.dialog.titleParents' : 'library.dialog.title',
      )}
      description={t('library.dialog.description')}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="button" onClick={() => void send()} disabled={busy !== 'idle'}>
            {busy !== 'idle' ? <Spinner aria-hidden="true" /> : null}
            {busy === 'idle' ? t('library.dialog.send') : t('library.dialog.sending')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {t('library.dialog.limits', {
            doc: DB_LIMITS.LIBRARY_DOC_MAX_MIB,
            image: DB_LIMITS.LIBRARY_IMAGE_MAX_MIB,
            video: DB_LIMITS.LIBRARY_VIDEO_MAX_MIB,
          })}{' '}
          {t('library.dialog.videoHint')}
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-file`}>{t('library.dialog.file')}</Label>
          <Input
            id={`${ids}-file`}
            type="file"
            accept={SUBMIT_ACCEPT}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setConsent(false);
              setError(null);
            }}
          />
          {kind === 'image' ? (
            <p className="text-sm text-muted-foreground">{t('library.dialog.imageNote')}</p>
          ) : null}
          {kind === 'video' ? (
            <p className="text-sm text-muted-foreground">{t('library.dialog.videoNote')}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-title`}>{t('library.dialog.titleField')}</Label>
          <Input
            id={`${ids}-title`}
            value={title}
            maxLength={160}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-description`}>{t('library.dialog.descriptionField')}</Label>
          <Textarea
            id={`${ids}-description`}
            value={description}
            rows={3}
            maxLength={5000}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <FilterSelect
            label={t('library.dialog.category')}
            value={category}
            onValueChange={setCategory}
            disabled={categories.length === 1}
            options={categories.map((value) => ({
              value,
              label: t(labelKeys.resourceCategory(value)),
            }))}
          />
          <FilterSelect
            label={t('library.dialog.language')}
            value={language}
            onValueChange={setLanguage}
            options={RESOURCE_LANGUAGES.map((value) => ({
              value,
              label: t(labelKeys.resourceLanguage(value)),
            }))}
          />
        </div>
        {needsConsent ? (
          <div className="flex items-start gap-3">
            <Checkbox
              id={`${ids}-consent`}
              checked={consent}
              onCheckedChange={(checked) => setConsent(checked === true)}
              className="mt-0.5"
            />
            <Label htmlFor={`${ids}-consent`} className="leading-snug font-normal">
              {t('library.dialog.consent')}
            </Label>
          </div>
        ) : null}
        <p role="status" className="text-sm text-muted-foreground">
          {busy === 'preparing'
            ? t('library.dialog.preparing')
            : busy === 'sending'
              ? t('library.dialog.sending')
              : ''}
        </p>
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </ResponsiveDialog>
  );
}
