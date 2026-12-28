import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SegmentedFilter } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { USAGE_MAX_RANGE_DAYS } from '@/domain';

import {
  USAGE_PRESETS,
  isValidRange,
  matchPreset,
  presetRange,
  type UsagePreset,
  type UsageUrlState,
} from './usageView';

export interface UsageFiltersProps {
  range: { from: string; to: string };
  includeMinors: boolean;
  onChange: (patch: Partial<UsageUrlState>) => void;
}

/** Period presets, a custom range of at most 400 days and the "include members under 18" switch. */
export function UsageFilters({ range, includeMinors, onChange }: UsageFiltersProps) {
  const { t } = useTranslation();
  const id = useId();
  const preset = matchPreset(range.from, range.to);
  const [customOpen, setCustomOpen] = useState(preset === null);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const valid = isValidRange(from, to);

  const options = [
    ...USAGE_PRESETS.map((value) => ({ value, label: t(`adminUsage.presets.${value}`) })),
    { value: 'custom' as const, label: t('adminUsage.presets.custom') },
  ];

  const choose = (value: UsagePreset | 'custom') => {
    if (value === 'custom') {
      setFrom(range.from);
      setTo(range.to);
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    onChange(presetRange(value));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedFilter
          label={t('adminUsage.filters.period')}
          value={customOpen || preset === null ? 'custom' : preset}
          onValueChange={choose}
          options={options}
          size="sm"
        />
        <div className="flex items-center gap-2">
          <Switch
            id={`${id}-minors`}
            checked={includeMinors}
            onCheckedChange={(checked) => onChange({ includeMinors: checked })}
          />
          <Label htmlFor={`${id}-minors`}>{t('adminUsage.filters.includeMinors')}</Label>
        </div>
      </div>
      {customOpen ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) onChange({ from, to });
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-from`}>{t('adminUsage.filters.from')}</Label>
            <Input
              id={`${id}-from`}
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              aria-describedby={`${id}-hint`}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-to`}>{t('adminUsage.filters.to')}</Label>
            <Input
              id={`${id}-to`}
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              aria-describedby={`${id}-hint`}
            />
          </div>
          <Button type="submit" variant="outline" disabled={!valid}>
            {t('adminUsage.filters.apply')}
          </Button>
          <p id={`${id}-hint`} className="w-full text-sm text-muted-foreground">
            {t('adminUsage.filters.rangeHint', { days: USAGE_MAX_RANGE_DAYS })}
          </p>
        </form>
      ) : null}
    </div>
  );
}
