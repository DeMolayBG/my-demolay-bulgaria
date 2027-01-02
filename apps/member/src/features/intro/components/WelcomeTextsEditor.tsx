import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useAllLanguages } from '@/i18n/public';
import { toast } from 'sonner';

import { FormErrorAlert } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { errorMessageKey } from '@/data/errors';
import { useSetWelcomeTexts, useWelcomeTexts } from '@/data/hooks';
import {
  WELCOME_SECTIONS,
  WELCOME_TEXT_MAX,
  type WelcomeAudience,
  type WelcomeLanguage,
  type WelcomeSection,
  type WelcomeSectionTexts,
} from '@/domain';

const AUDIENCES: readonly WelcomeAudience[] = ['member', 'parent'];
const LANGUAGES: readonly WelcomeLanguage[] = ['bg', 'en'];

/**
 * The welcome page texts (help.manage): one audience and language at a time, the four sections shown
 * with the text in force (the stored one, or the default of the app). Saving the default text, or an
 * empty field, stores nothing for that section, so later changes to the default still reach it.
 */
export function WelcomeTextsEditor() {
  const { t } = useTranslation();
  const stored = useWelcomeTexts();
  const [audience, setAudience] = useState<WelcomeAudience>('member');
  const [language, setLanguage] = useState<WelcomeLanguage>('bg');

  return (
    <details className="rounded-lg border p-4">
      <summary className="cursor-pointer font-medium">{t('intro.editor.title')}</summary>
      <div className="mt-3 flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{t('intro.editor.description')}</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium" id="welcome-editor-audience">
              {t('intro.editor.audience')}
            </span>
            <ToggleGroup
              type="single"
              variant="outline"
              value={audience}
              aria-labelledby="welcome-editor-audience"
              onValueChange={(next) => next && setAudience(next as WelcomeAudience)}
            >
              {AUDIENCES.map((a) => (
                <ToggleGroupItem key={a} value={a}>
                  {t(`intro.editor.audiences.${a}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium" id="welcome-editor-language">
              {t('intro.editor.language')}
            </span>
            <ToggleGroup
              type="single"
              variant="outline"
              value={language}
              aria-labelledby="welcome-editor-language"
              onValueChange={(next) => next && setLanguage(next as WelcomeLanguage)}
            >
              {LANGUAGES.map((l) => (
                <ToggleGroupItem key={l} value={l}>
                  {t(`intro.editor.languages.${l}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>
        {stored.data ? (
          <VariantForm
            key={`${audience}:${language}:${stored.dataUpdatedAt}`}
            audience={audience}
            language={language}
            stored={stored.data[audience][language]}
          />
        ) : (
          <Spinner aria-hidden="true" />
        )}
      </div>
    </details>
  );
}

function VariantForm({
  audience,
  language,
  stored,
}: {
  audience: WelcomeAudience;
  language: WelcomeLanguage;
  stored: WelcomeSectionTexts;
}) {
  const { t, i18n } = useTranslation();
  useAllLanguages();
  const save = useSetWelcomeTexts();
  const fixedT = i18n.getFixedT(language);
  const defaultText = (section: WelcomeSection) => fixedT(`intro.defaults.${audience}.${section}`);
  const [values, setValues] = useState<WelcomeSectionTexts>(
    () =>
      Object.fromEntries(
        WELCOME_SECTIONS.map((s) => [s, stored[s] || defaultText(s)]),
      ) as WelcomeSectionTexts,
  );
  const [error, setError] = useState<string | undefined>();

  const submit = async () => {
    const texts = Object.fromEntries(
      WELCOME_SECTIONS.map((s) => {
        const value = values[s].trim();
        return [s, value === defaultText(s).trim() ? '' : value];
      }),
    ) as WelcomeSectionTexts;
    try {
      await save.mutateAsync({ audience, language, texts });
      setError(undefined);
      toast.success(t('intro.editor.saved'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <>
      <FormErrorAlert message={error} />
      {WELCOME_SECTIONS.map((section) => {
        const id = `welcome-editor-${section}`;
        return (
          <div key={section} className="flex flex-col gap-1.5">
            <Label htmlFor={id}>{t(`intro.welcome.sections.${section}`)}</Label>
            <Textarea
              id={id}
              lang={language}
              rows={6}
              maxLength={WELCOME_TEXT_MAX}
              value={values[section]}
              onChange={(event) => setValues({ ...values, [section]: event.target.value })}
            />
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setValues({ ...values, [section]: defaultText(section) })}
              >
                {t('intro.editor.useDefault')}
              </Button>
              <span className="text-xs text-muted-foreground">
                {t('intro.editor.count', { count: values[section].length, max: WELCOME_TEXT_MAX })}
              </span>
            </div>
          </div>
        );
      })}
      <Button
        type="button"
        className="self-start"
        disabled={save.isPending}
        onClick={() => void submit()}
      >
        {save.isPending ? <Spinner aria-hidden="true" /> : null}
        {t('intro.editor.save')}
      </Button>
    </>
  );
}
