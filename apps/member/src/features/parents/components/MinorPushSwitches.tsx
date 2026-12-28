import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { errorMessageKey } from '@/data/errors';
import { useMinorPushList, useSetMinorPush } from '@/data/hooks';
import { PUSH_SWITCH_CATEGORIES, type MinorPushControl, type PushSwitchCategory } from '@/domain';
import { labelKeys } from '@/i18n/labels';
import { useFormatters, useLocalized } from '@/i18n/public';

/** One child: "everything off", or the categories one by one, with its own Save. */
function ChildSwitches({ control }: { control: MinorPushControl }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const fmt = useFormatters();
  const save = useSetMinorPush();
  const [allOff, setAllOff] = useState(control.allOff);
  const [off, setOff] = useState<PushSwitchCategory[]>(control.offCategories);
  const name = text(control.displayName);
  const base = `minor-push-${control.childId}`;
  const changed =
    allOff !== control.allOff ||
    off.length !== control.offCategories.length ||
    off.some((c) => !control.offCategories.includes(c));

  const toggle = (category: PushSwitchCategory, checked: boolean) =>
    setOff((current) =>
      checked ? [...current, category] : current.filter((value) => value !== category),
    );

  const submit = async () => {
    try {
      await save.mutateAsync({ childId: control.childId, allOff, offCategories: off });
      toast.success(t('parents.children.saved'));
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      toast.error(t(key, params));
    }
  };

  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <legend className="px-1 font-semibold">{t('parents.children.childLabel', { name })}</legend>
      <div className="flex min-h-11 items-center justify-between gap-4">
        <label htmlFor={`${base}-all`} className="text-sm font-medium">
          {t('parents.children.allOff')}
        </label>
        <Switch id={`${base}-all`} checked={allOff} onCheckedChange={setAllOff} />
      </div>
      <fieldset className="flex flex-col gap-1" disabled={allOff}>
        <legend className="text-sm text-muted-foreground">
          {t('parents.children.categoriesLabel')}
        </legend>
        {PUSH_SWITCH_CATEGORIES.map((category) => {
          const id = `${base}-${category}`;
          const label = t(labelKeys.notificationCategory(category));
          return (
            <div key={category} className="flex min-h-11 items-center gap-3">
              <Checkbox
                id={id}
                checked={allOff || off.includes(category)}
                disabled={allOff}
                aria-label={t('parents.children.categoryOff', { category: label })}
                onCheckedChange={(checked) => toggle(category, checked === true)}
              />
              <label htmlFor={id} className="text-sm">
                {label}
              </label>
            </div>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {control.updatedAt
            ? t('parents.children.updated', { date: fmt.date(control.updatedAt) })
            : t('parents.children.until18')}
        </p>
        <Button onClick={() => void submit()} disabled={!changed || save.isPending}>
          {t('parents.children.save')}
        </Button>
      </div>
    </fieldset>
  );
}

/**
 * "Your children" in the parents' section (M2j decision 7): a linked parent turns off a minor's
 * phone notifications, all of them or by category. In-app notifications and e-mails are untouched.
 * Parents are addressed with "вие".
 */
export function MinorPushSwitches() {
  const { t } = useTranslation();
  const list = useMinorPushList();
  return (
    <section aria-labelledby="minor-push-title" className="flex flex-col gap-3">
      <h2 id="minor-push-title" className="text-lg font-semibold">
        {t('parents.children.title')}
      </h2>
      <p className="max-w-prose text-sm text-muted-foreground">
        {t('parents.children.description')}
      </p>
      {list.isPending ? (
        <ListSkeleton rows={1} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState variant="card" title={t('parents.children.empty')} />
      ) : (
        <div className="flex flex-col gap-3">
          {list.data.map((control) => (
            <ChildSwitches
              key={`${control.childId}:${control.updatedAt ?? ''}`}
              control={control}
            />
          ))}
        </div>
      )}
    </section>
  );
}
