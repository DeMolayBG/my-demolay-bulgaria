import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCan } from '@/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import { useObligatoryDayGuides, useSetObligatoryDayGuide } from '@/data/hooks';
import { OBLIGATORY_GUIDE_LIMITS, type ObligatoryDayGuide, type ObligatoryDayId } from '@/domain';
import { guideOfficeCodes } from '@/domain/offices';

import { ideasFromText } from '../../obligatoryGuide';

type Lang = 'bg' | 'en';
const LANGS: readonly Lang[] = ['bg', 'en'];

function GuideEditor({ guide, onDone }: { guide: ObligatoryDayGuide; onDone: () => void }) {
  const { t } = useTranslation();
  const base = useId();
  const save = useSetObligatoryDayGuide();
  const [officeCode, setOfficeCode] = useState(guide.officeCode);
  const [when, setWhen] = useState({ ...guide.window });
  const [ideas, setIdeas] = useState({
    bg: guide.ideas.bg.join('\n'),
    en: guide.ideas.en.join('\n'),
  });
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      await save.mutateAsync({
        day: guide.day,
        input: {
          officeCode,
          window: when,
          ideas: { bg: ideasFromText(ideas.bg), en: ideasFromText(ideas.en) },
        },
      });
      toast.success(t('obligatoryDays.guide.saved'));
      onDone();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-3"
      aria-label={t('obligatoryDays.guide.editTitle')}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${base}-office`}>{t('obligatoryDays.guide.office')}</Label>
        <select
          id={`${base}-office`}
          className="h-11 w-full rounded-md border border-input bg-card px-3 text-base focus-ring"
          value={officeCode}
          onChange={(event) => setOfficeCode(event.target.value)}
        >
          {guideOfficeCodes().map((code) => (
            <option key={code} value={code}>
              {t(`offices.names.${code}`)}
            </option>
          ))}
        </select>
      </div>
      {LANGS.map((lang) => (
        <div key={lang} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${base}-window-${lang}`}>
              {t(`obligatoryDays.guide.window_${lang}`)}
            </Label>
            <Input
              id={`${base}-window-${lang}`}
              value={when[lang]}
              maxLength={OBLIGATORY_GUIDE_LIMITS.window}
              onChange={(event) => setWhen((w) => ({ ...w, [lang]: event.target.value }))}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${base}-ideas-${lang}`}>
              {t(`obligatoryDays.guide.ideas_${lang}`)}
            </Label>
            <Textarea
              id={`${base}-ideas-${lang}`}
              rows={4}
              value={ideas[lang]}
              aria-describedby={`${base}-ideas-hint`}
              onChange={(event) => setIdeas((i) => ({ ...i, [lang]: event.target.value }))}
            />
          </div>
        </div>
      ))}
      <p id={`${base}-ideas-hint`} className="text-sm text-muted-foreground">
        {t('obligatoryDays.guide.ideasHint', {
          max: OBLIGATORY_GUIDE_LIMITS.ideas,
          chars: OBLIGATORY_GUIDE_LIMITS.idea,
        })}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {t('obligatoryDays.guide.save')}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          {t('obligatoryDays.guide.cancel')}
        </Button>
      </div>
    </form>
  );
}

/**
 * The guidance of one obligatory day (20260101985100): when it is usually held, the officer who
 * usually leads it and a few ideas. A system administrator edits it in place.
 */
export function ObligatoryDayGuidance({ day }: { day: ObligatoryDayId }) {
  const { t, i18n } = useTranslation();
  const guides = useObligatoryDayGuides();
  const canEdit = useCan('system.manage');
  const [editing, setEditing] = useState(false);
  const lang: Lang = i18n.language.startsWith('en') ? 'en' : 'bg';
  const guide = guides.data?.find((g) => g.day === day);

  if (guides.isPending) return <Skeleton className="h-24 w-full" aria-hidden="true" />;
  if (!guide) return null;

  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-sans text-sm font-bold">{t('obligatoryDays.guide.title')}</h3>
      {editing ? (
        <GuideEditor guide={guide} onDone={() => setEditing(false)} />
      ) : (
        <>
          <dl className="grid gap-1 sm:grid-cols-[auto_1fr] sm:gap-x-3">
            <dt className="font-medium">{t('obligatoryDays.guide.when')}</dt>
            <dd className="text-muted-foreground">{guide.window[lang] || guide.window.bg}</dd>
            <dt className="font-medium">{t('obligatoryDays.guide.leads')}</dt>
            <dd className="text-muted-foreground">{t(`offices.names.${guide.officeCode}`)}</dd>
          </dl>
          <p className="font-medium">{t('obligatoryDays.guide.ideas')}</p>
          <ul className="list-inside list-disc text-muted-foreground">
            {(guide.ideas[lang].length > 0 ? guide.ideas[lang] : guide.ideas.bg).map((idea) => (
              <li key={idea}>{idea}</li>
            ))}
          </ul>
          {canEdit ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => setEditing(true)}
            >
              {t('obligatoryDays.guide.edit')}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}
