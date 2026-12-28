import { MinusIcon, PlusIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';

/**
 * "Guests coming with me" (M2j.4): a number between two buttons, each with its own name, so it works
 * without a pointer. The value is announced when it changes; the limit is stated in text.
 */
export function GuestStepper({
  value,
  limit,
  canAdd,
  disabled,
  onChange,
}: {
  value: number;
  limit: number;
  /** False when one more guest would not fit in the places left. */
  canAdd: boolean;
  disabled?: boolean;
  onChange: (next: number) => void;
}) {
  const { t } = useTranslation();
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-wrap items-center gap-3">
      <span id={labelId} className="font-medium">
        {t('guests.reply.stepper')}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t('guests.reply.fewer')}
          disabled={disabled || value <= 0}
          onClick={() => onChange(value - 1)}
        >
          <MinusIcon aria-hidden="true" />
        </Button>
        <output aria-live="polite" className="min-w-8 text-center text-lg font-bold tabular-nums">
          {value}
        </output>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t('guests.reply.more')}
          disabled={disabled || value >= limit || !canAdd}
          onClick={() => onChange(value + 1)}
        >
          <PlusIcon aria-hidden="true" />
        </Button>
      </div>
      <span className="text-sm text-muted-foreground">
        {t('guests.reply.limit', { count: limit })}
      </span>
    </div>
  );
}
