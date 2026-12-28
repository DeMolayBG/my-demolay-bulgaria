import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { usePointsCatalogue } from '@/data/hooks';
import type { PointsActivityCode, PointsBrother } from '@/domain';
import { useLocalized } from '@/i18n/public';

import { dayOffset } from '../lib/dates';

const SELECT =
  'h-11 w-full rounded-md border border-input bg-card px-3 text-base focus-ring disabled:opacity-50';

/** The brothers of the chapter (the console's list), by name. */
export function BrotherField({
  brothers,
  value,
  onChange,
}: {
  brothers: PointsBrother[];
  value: string;
  onChange: (subjectId: string) => void;
}) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('points.form.brother')}</Label>
      <select id={id} className={SELECT} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('points.form.pick')}</option>
        {brothers.map((b) => (
          <option key={b.subjectId} value={b.subjectId}>
            {text(b.displayName)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The activities an officer records (active `recorded` rows of the catalogue), with their points. */
export function ActivityField({
  value,
  onChange,
}: {
  value: string;
  onChange: (code: PointsActivityCode | '') => void;
}) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const id = useId();
  const catalogue = usePointsCatalogue();
  const rows = (catalogue.data ?? []).filter(
    (c) =>
      c.active && c.source === 'recorded' && c.code !== 'discretion' && c.code !== 'exceptional',
  );
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('points.form.activity')}</Label>
      <select
        id={id}
        className={SELECT}
        value={value}
        onChange={(e) => onChange(e.target.value as PointsActivityCode | '')}
      >
        <option value="">{t('points.form.pickActivity')}</option>
        {rows.map((c) => (
          <option key={c.code} value={c.code}>
            {`${text(c.name)} (${c.basePoints * (c.official ? 2 : 1)})`}
          </option>
        ))}
      </select>
    </div>
  );
}

export function DateField({ value, onChange }: { value: string; onChange: (d: string) => void }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('points.form.date')}</Label>
      <Input
        id={id}
        type="date"
        max={dayOffset(0)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function PointsField({
  value,
  max,
  onChange,
}: {
  value: string;
  max: number;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{`${t('points.form.points')} (1–${max})`}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** The reason, with the warning that every brother reads it (no health or family details, no other minor's name). */
export function ReasonField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const hint = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{t('points.form.reason')}</Label>
      <Textarea
        id={id}
        aria-describedby={hint}
        maxLength={500}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={hint} className="text-sm text-muted-foreground">
        {t('points.manage.reasonWarning')}
      </p>
    </div>
  );
}
