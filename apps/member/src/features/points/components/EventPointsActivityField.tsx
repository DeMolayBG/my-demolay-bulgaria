import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Label } from '@/components/ui/label';
import { errorMessageKey } from '@/data/errors';
import {
  useEventPointsActivity,
  usePointsCatalogue,
  usePointsStatus,
  useSetEventPointsActivity,
} from '@/data/hooks';
import { POINTS_EVENT_ACTIVITIES, type ID, type PointsEventActivity } from '@/domain';
import { useLocalized } from '@/i18n/public';

import { categoryName } from '../lib/labels';

/**
 * The event editor's "points for attendance" (M2k.5): the activity a brother present at the event scores, by default
 * from the event's category (a rehearsal from its kind). Saved on change; it locks once the attendance sheet has rows.
 * Shown only while the points are on and to whoever may update the event (the server decides).
 */
export function EventPointsActivityField({ eventId }: { eventId: ID }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const id = useId();
  const hint = useId();
  const status = usePointsStatus();
  const enabled = status.data?.enabled === true;
  const activity = useEventPointsActivity(eventId, enabled);
  const catalogue = usePointsCatalogue(enabled);
  const set = useSetEventPointsActivity();
  if (!enabled || !activity.data) return null;
  const data = activity.data;
  const label = (code: PointsEventActivity | 'national_event') =>
    code === 'none' ? t('points.eventField.none') : categoryName(catalogue.data, code, text);
  return (
    <div className="mt-6 flex max-w-xl flex-col gap-1 border-t pt-6">
      <Label htmlFor={id}>{t('points.eventField.label')}</Label>
      <select
        id={id}
        aria-describedby={hint}
        className="h-11 w-full rounded-md border border-input bg-card px-3 text-base focus-ring disabled:opacity-50"
        value={data.activity ?? ''}
        disabled={data.locked || set.isPending}
        onChange={(event) => {
          const value = (event.target.value || null) as PointsEventActivity | null;
          set.mutate(
            { eventId, activity: value },
            {
              onSuccess: () => toast.success(t('points.eventField.saved')),
              onError: (error) => {
                const { key, params } = errorMessageKey(error);
                toast.error(t(key, params));
              },
            },
          );
        }}
      >
        <option value="">
          {data.activity === null
            ? t('points.eventField.default', {
                activity: label(data.effective as PointsEventActivity),
              })
            : t('points.eventField.defaultPlain')}
        </option>
        {POINTS_EVENT_ACTIVITIES.map((code) => (
          <option key={code} value={code}>
            {label(code)}
          </option>
        ))}
      </select>
      <p id={hint} className="text-sm text-muted-foreground">
        {data.locked
          ? t('points.eventField.locked')
          : t('points.eventField.hint', { points: data.points })}
      </p>
    </div>
  );
}
