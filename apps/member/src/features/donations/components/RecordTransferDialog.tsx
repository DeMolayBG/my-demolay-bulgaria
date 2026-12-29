import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { FormErrorAlert, ResponsiveDialog } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessageKey } from '@/data/errors';
import { useDonorSearch, useRecordDonationTransfer } from '@/data/hooks';
import { parseEuroToCents } from '@/domain/schemas/dues';
import {
  TRANSFER_MAX_CENTS,
  TRANSFER_REFERENCE_MAX,
  type DonorCandidate,
} from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { Field } from '@/features/treasury/components/Field';
import { describedBy } from '@/features/treasury/lib/fieldProps';
import { toSofiaDateKey, useFormatters, useLocalized } from '@/i18n/public';
import { clock } from '@/lib/clock';

type FieldName = 'donor' | 'amount' | 'receivedOn' | 'reference';

export interface RecordTransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Records a bank transfer the Foundation received as a donation of an account (national payment.record; follow-up
 * 2026-12-29). The donor is found by name or DeM ID (never an e-mail); a check step shows what will be written, because a
 * recorded donation cannot be deleted. The donor is thanked, and gets a receipt when they asked for receipts.
 */
export function RecordTransferDialog({ open, onOpenChange }: RecordTransferDialogProps) {
  const { t } = useTranslation();
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('donate.transfer.title')}
      description={t('donate.transfer.intro')}
      size="lg"
    >
      {open && <TransferForm onDone={() => onOpenChange(false)} />}
    </ResponsiveDialog>
  );
}

function TransferForm({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const fmt = useFormatters();
  const money = useMoney();
  const record = useRecordDonationTransfer();
  const base = useId();
  const ids = {
    search: `${base}-search`,
    amount: `${base}-amount`,
    receivedOn: `${base}-received`,
    reference: `${base}-reference`,
  };
  const today = toSofiaDateKey(clock.now());
  const [search, setSearch] = useState('');
  const [donor, setDonor] = useState<DonorCandidate | null>(null);
  const [amount, setAmount] = useState('');
  const [receivedOn, setReceivedOn] = useState(today);
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [checking, setChecking] = useState<number | null>(null);
  const donorRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const receivedOnRef = useRef<HTMLInputElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);
  const query = search.trim();
  const results = useDonorSearch(query, !donor);

  const validate = (): number | null => {
    const next: Partial<Record<FieldName, string>> = {};
    if (!donor) next.donor = t('donate.transfer.pickDonor');
    const cents = parseEuroToCents(amount);
    if (cents === null || cents < 1 || cents > TRANSFER_MAX_CENTS)
      next.amount = t('donate.transfer.invalidAmount');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedOn) || receivedOn > today)
      next.receivedOn = t('donate.transfer.invalidDate');
    if (!reference.trim()) next.reference = t('donate.transfer.invalidReference');
    setErrors(next);
    const first = (['donor', 'amount', 'receivedOn', 'reference'] as const).find((f) => next[f]);
    const target = {
      donor: donorRef,
      amount: amountRef,
      receivedOn: receivedOnRef,
      reference: referenceRef,
    };
    if (first) target[first].current?.focus();
    return first ? null : cents;
  };

  const check = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const cents = validate();
    if (cents !== null) setChecking(cents);
  };

  const save = async () => {
    if (checking === null || !donor) return;
    try {
      await record.mutateAsync({
        userId: donor.userId,
        amountCents: checking,
        receivedOn,
        reference: reference.trim(),
      });
      toast.success(t('donate.transfer.saved'));
      onDone();
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      setFormError(t(key, params));
      setChecking(null);
    }
  };

  if (checking !== null && donor) {
    return (
      <div className="flex flex-col gap-4">
        <FormErrorAlert message={formError} />
        <div role="status" className="rounded-md border p-3">
          <p className="font-medium">{t('donate.transfer.confirmTitle')}</p>
          <p className="mt-1 text-sm">
            {t('donate.transfer.confirmBody', {
              amount: money.eur(checking),
              name: text(donor.displayName),
              date: fmt.date(`${receivedOn}T12:00:00Z`),
              reference: reference.trim(),
            })}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setChecking(null)}>
            {t('donate.transfer.back')}
          </Button>
          <Button type="button" disabled={record.isPending} onClick={() => void save()}>
            {t('donate.transfer.record')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={check} className="flex flex-col gap-4">
      <FormErrorAlert message={formError} />
      {donor ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
          <p>
            <span className="text-sm text-muted-foreground">{t('donate.transfer.donor')}: </span>
            <span className="font-medium">{text(donor.displayName)}</span>
            {donor.demId && <span className="text-muted-foreground"> · {donor.demId}</span>}
            <span className="text-muted-foreground"> · {text(donor.chapterName)}</span>
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setDonor(null)}>
            {t('donate.transfer.change')}
          </Button>
        </div>
      ) : (
        <Field
          id={ids.search}
          label={t('donate.transfer.search')}
          hint={t('donate.transfer.searchHint')}
          error={errors.donor}
        >
          <Input
            id={ids.search}
            ref={donorRef}
            value={search}
            autoComplete="off"
            aria-invalid={!!errors.donor}
            aria-describedby={describedBy(ids.search, true, errors.donor)}
            onChange={(e) => setSearch(e.target.value)}
          />
          {query.length >= 2 && (
            <div aria-live="polite">
              {results.data && results.data.length === 0 && (
                <p className="text-sm text-muted-foreground">{t('donate.transfer.noResults')}</p>
              )}
              {results.data && results.data.length > 0 && (
                <ul className="mt-1 flex flex-col gap-1" aria-label={t('donate.transfer.donor')}>
                  {results.data.map((row) => (
                    <li key={row.userId}>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-auto min-h-11 w-full justify-start text-left whitespace-normal"
                        onClick={() => setDonor(row)}
                      >
                        {text(row.displayName)}
                        {row.demId ? ` · ${row.demId}` : ''} · {text(row.chapterName)}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={ids.amount} label={t('donate.transfer.amount')} error={errors.amount}>
          <Input
            id={ids.amount}
            ref={amountRef}
            inputMode="decimal"
            value={amount}
            autoComplete="off"
            aria-invalid={!!errors.amount}
            aria-describedby={describedBy(ids.amount, false, errors.amount)}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field
          id={ids.receivedOn}
          label={t('donate.transfer.receivedOn')}
          error={errors.receivedOn}
        >
          <Input
            id={ids.receivedOn}
            ref={receivedOnRef}
            type="date"
            max={today}
            value={receivedOn}
            aria-invalid={!!errors.receivedOn}
            aria-describedby={describedBy(ids.receivedOn, false, errors.receivedOn)}
            onChange={(e) => setReceivedOn(e.target.value)}
          />
        </Field>
      </div>
      <Field
        id={ids.reference}
        label={t('donate.transfer.reference')}
        hint={t('donate.transfer.referenceHint')}
        error={errors.reference}
      >
        <Input
          id={ids.reference}
          ref={referenceRef}
          value={reference}
          maxLength={TRANSFER_REFERENCE_MAX}
          autoComplete="off"
          aria-invalid={!!errors.reference}
          aria-describedby={describedBy(ids.reference, true, errors.reference)}
          onChange={(e) => setReference(e.target.value)}
        />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t('common.actions.cancel')}
        </Button>
        <Button type="submit">{t('donate.transfer.next')}</Button>
      </div>
    </form>
  );
}
