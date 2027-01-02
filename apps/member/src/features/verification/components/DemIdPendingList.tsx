import { IdCardIcon } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { StatusBadge } from '@/components/common/Badges';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { DateTime } from '@/components/common/DateDisplay';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { useChapterName } from '@/components/common/useChapterName';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConflictError } from '@/data/errors';
import { useDemIdPending, useSetDemId } from '@/data/hooks';
import type { DemIdPendingRow } from '@/domain';
import { labelKeys, useLocalized } from '@/i18n/public';

/**
 * "DeM ID pending" (owner 2027-01-02): members who signed up without a DeMolay ID, usually invited by
 * the national staff. A national verifier adds the ID DeMolay International issued. When a registry
 * record already holds that ID, the server asks first and the record is linked only on confirmation.
 * The ID is typed by a person; nothing here suggests one from a name.
 */
export function DemIdPendingList() {
  const { t } = useTranslation();
  const query = useDemIdPending();
  const [open, setOpen] = useState<DemIdPendingRow | null>(null);

  if (query.isPending) return <ListSkeleton rows={2} />;
  if (query.isError) {
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        isRetrying={query.isRefetching}
      />
    );
  }
  const rows = query.data;
  return (
    <>
      <p className="text-sm text-muted-foreground">{t('verification.demId.description')}</p>
      {rows.length === 0 ? (
        <EmptyState
          variant="card"
          icon={IdCardIcon}
          title={t('verification.demId.emptyTitle')}
          description={t('verification.demId.emptyDescription')}
        />
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {t('verification.demId.count', { count: rows.length })}
          </p>
          <ul className="grid gap-3 lg:grid-cols-2">
            {rows.map((row) => (
              <li key={row.userId}>
                <DemIdPendingCard row={row} onAdd={() => setOpen(row)} />
              </li>
            ))}
          </ul>
        </>
      )}
      {open ? <AddDemIdDialogs row={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function DemIdPendingCard({ row, onAdd }: { row: DemIdPendingRow; onAdd: () => void }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const chapterName = useChapterName();
  const name = text(row.displayName);
  return (
    <article className="flex h-full flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{name}</h2>
          <p className="text-sm text-muted-foreground">
            {t(labelKeys.memberType(row.memberType))} · {chapterName(row.chapterId)}
          </p>
        </div>
        <StatusBadge kind="account" status={row.status} />
      </div>
      <p className="text-sm text-muted-foreground">
        {t('verification.demId.joined')} <DateTime value={row.createdAt} format="date" />
        {row.viaInvitation ? ` · ${t('verification.demId.viaInvitation')}` : null}
      </p>
      <div className="mt-auto">
        <Button
          variant="outline"
          onClick={onAdd}
          aria-label={t('verification.demId.addNamed', { name })}
        >
          {t('verification.demId.add')}
        </Button>
      </div>
    </article>
  );
}

/** The ID dialog, then (only when the server says a registry record holds the ID) the link confirmation. */
function AddDemIdDialogs({ row, onClose }: { row: DemIdPendingRow; onClose: () => void }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const setDemId = useSetDemId();
  const fieldId = useId();
  const [value, setValue] = useState('');
  const [step, setStep] = useState<'id' | 'link'>('id');
  // The ID dialog closes itself when its action resolves; moving on to the link question is not a close.
  const movingToLink = useRef(false);
  const name = text(row.displayName);
  const demId = value.trim().toUpperCase();

  const save = async (linkRecord: boolean) => {
    await setDemId.mutateAsync({ userId: row.userId, demId, linkRecord });
    toast.success(t('verification.demId.saved'));
    onClose();
  };

  if (step === 'link') {
    return (
      <ConfirmDialog
        key="link"
        open
        onOpenChange={(next) => (next ? undefined : onClose())}
        title={t('verification.demId.linkTitle')}
        description={t('verification.demId.linkDescription', { demId, name })}
        confirmLabel={t('verification.demId.linkConfirm')}
        onConfirm={() => save(true)}
      />
    );
  }
  return (
    <ConfirmDialog
      key="id"
      open
      onOpenChange={(next) => {
        if (!next && !movingToLink.current) onClose();
      }}
      title={t('verification.demId.dialogTitle')}
      description={t('verification.demId.dialogDescription', { name })}
      confirmLabel={t('verification.demId.save')}
      onConfirm={async () => {
        try {
          await save(false);
        } catch (error) {
          if (
            error instanceof ConflictError &&
            error.reasonKey === 'accounts.errors.demIdRecordExists'
          ) {
            movingToLink.current = true;
            setStep('link');
            return;
          }
          throw error;
        }
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={fieldId}>{t('verification.demId.field')}</Label>
        <Input
          id={fieldId}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          required
          aria-required
        />
      </div>
    </ConfirmDialog>
  );
}
