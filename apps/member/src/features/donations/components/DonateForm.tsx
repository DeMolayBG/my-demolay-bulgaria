import { CreditCardIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { errorMessageKey } from '@/data/errors';
import { useStartDonation } from '@/data/hooks';
import {
  DONATION_KINDS,
  DONATION_PRESETS,
  donationAmountValid,
  type DonationKind,
  type DonationLimits,
  type DonationPreferences,
} from '@/domain/types/donations';
import { checkoutNavigation } from '@/features/dues/lib/checkout';
import { useMoney } from '@/features/dues/lib/money';
import { cn } from '@/lib/utils';

import { useDonorVoice } from '../lib/voice';
import { ChoiceCheckbox } from './ChoiceCheckbox';

const OTHER = 'other';

export interface DonateFormProps {
  limits: DonationLimits;
  /** Card payments are on (the build switch and the server). */
  cardAvailable: boolean;
  /** A monthly donation is already active: the monthly choice is offered no more. */
  monthlyActive: boolean;
  /** The donor's saved choices; the form starts from them and saves a change with the donation. */
  preferences: DonationPreferences;
}

function Choice({
  name,
  value,
  checked,
  disabled,
  onChange,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-4 text-base has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
        checked ? 'border-primary bg-primary/10 font-semibold' : 'bg-card',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="size-4 accent-current"
      />
      {children}
    </label>
  );
}

/**
 * One-off or monthly, a preset amount or another in whole euros, then the provider's hosted card page. The amount is
 * checked here for the message only: the server fixes it when the session is prepared, and the checkout never sends it.
 */
export function DonateForm({ limits, cardAvailable, monthlyActive, preferences }: DonateFormProps) {
  const { t } = useTranslation();
  const money = useMoney();
  const voice = useDonorVoice();
  const start = useStartDonation();
  const [kind, setKind] = useState<DonationKind>('one_off');
  const [choice, setChoice] = useState<string>(String(DONATION_PRESETS.one_off[1]));
  const [other, setOther] = useState('');
  const [touched, setTouched] = useState(false);
  const [choices, setChoices] = useState(preferences);
  const name = useId();
  const otherId = useId();
  const hintId = useId();
  const errorId = useId();
  const reasonId = useId();

  const [min, max] =
    kind === 'monthly'
      ? [limits.monthlyMinCents, limits.monthlyMaxCents]
      : [limits.oneOffMinCents, limits.oneOffMaxCents];
  const typed = other.trim();
  const otherCents = /^\d{1,6}$/.test(typed) ? Number(typed) * 100 : Number.NaN;
  const cents = choice === OTHER ? otherCents : Number(choice);
  const valid = donationAmountValid(kind, cents, limits);
  const range = { min: money.eur(min), max: money.eur(max) };
  const showError = choice === OTHER && touched && !valid;

  const pickKind = (next: DonationKind) => {
    setKind(next);
    setChoice(String(DONATION_PRESETS[next][1]));
    setOther('');
    setTouched(false);
  };

  const disabledReason = !cardAvailable
    ? t('donate.form.unavailable', voice)
    : kind === 'monthly' && monthlyActive
      ? t('donate.form.monthlyTaken', voice)
      : null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (!valid || disabledReason) return;
    try {
      const changed =
        choices.showName !== preferences.showName ||
        choices.wantsReceipt !== preferences.wantsReceipt;
      const { url } = await start.mutateAsync({
        kind,
        amountCents: cents,
        ...(changed ? { preferences: choices } : {}),
      });
      checkoutNavigation.go(url);
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      toast.error(t(key, params));
    }
  };

  const amountLabel = valid ? money.eur(cents) : '';
  const label =
    kind === 'monthly'
      ? t('donate.form.giveMonthly', { ...voice, amount: amountLabel })
      : t('donate.form.giveOnce', { ...voice, amount: amountLabel });

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => void submit(event)} noValidate>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('donate.form.kindLegend')}</legend>
        <div className="flex flex-wrap gap-2">
          {DONATION_KINDS.map((k) => (
            <Choice
              key={k}
              name={`${name}-kind`}
              value={k}
              checked={kind === k}
              onChange={() => pickKind(k)}
            >
              {t(`donate.form.kind.${k}`)}
            </Choice>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2" aria-describedby={hintId}>
        <legend className="mb-2 text-sm font-medium">{t('donate.form.amountLegend')}</legend>
        <div className="flex flex-wrap gap-2">
          {DONATION_PRESETS[kind].map((preset) => (
            <Choice
              key={preset}
              name={`${name}-amount`}
              value={String(preset)}
              checked={choice === String(preset)}
              onChange={() => setChoice(String(preset))}
            >
              {money.eur(preset)}
            </Choice>
          ))}
          <Choice
            name={`${name}-amount`}
            value={OTHER}
            checked={choice === OTHER}
            onChange={() => setChoice(OTHER)}
          >
            {t('donate.form.other')}
          </Choice>
        </div>
        {choice === OTHER && (
          <div className="flex max-w-xs flex-col gap-1">
            <Label htmlFor={otherId}>{t('donate.form.other')}</Label>
            <Input
              id={otherId}
              inputMode="numeric"
              autoComplete="off"
              value={other}
              aria-invalid={showError || undefined}
              aria-describedby={showError ? `${hintId} ${errorId}` : hintId}
              onChange={(event) => setOther(event.target.value)}
              onBlur={() => setTouched(true)}
            />
          </div>
        )}
        <p id={hintId} className="text-sm text-muted-foreground">
          {t('donate.form.hint', range)}
        </p>
        {showError && (
          <p id={errorId} className="text-sm text-destructive">
            {t('donate.form.invalid', { ...voice, ...range })}
          </p>
        )}
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">{t('donate.choices.title', voice)}</legend>
        <ChoiceCheckbox
          checked={choices.showName}
          onChange={(showName) => setChoices((c) => ({ ...c, showName }))}
          label={t('donate.choices.showName')}
          hint={t('donate.choices.showNameHint')}
        />
        <ChoiceCheckbox
          checked={choices.wantsReceipt}
          onChange={(wantsReceipt) => setChoices((c) => ({ ...c, wantsReceipt }))}
          label={t('donate.choices.wantsReceipt')}
        />
        <p className="text-sm text-muted-foreground">{t('donate.choices.formNote', voice)}</p>
      </fieldset>
      <div className="flex flex-col gap-2">
        <div>
          <Button
            type="submit"
            size="lg"
            disabled={!!disabledReason || start.isPending}
            aria-describedby={disabledReason ? reasonId : undefined}
          >
            <CreditCardIcon aria-hidden="true" />
            {start.isPending ? t('donate.form.starting') : label}
          </Button>
        </div>
        {disabledReason ? (
          <p id={reasonId} className="text-sm text-muted-foreground">
            {disabledReason}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{t('donate.form.cardNote', voice)}</p>
        )}
      </div>
    </form>
  );
}
