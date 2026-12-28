import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ErrorState } from '@/components/common/ErrorState';
import { FormErrorAlert } from '@/components/common/FormFields';
import { FormSkeleton } from '@/components/common/LoadingSkeletons';
import { InfoNotice } from '@/components/common/InfoNotice';
import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageKey } from '@/data/errors';
import { useApproveExcuse, useMinutes } from '@/data/hooks';
import type { AbsenceFlag } from '@/domain/types/minutes';
import type { OfficeTermView } from '@/domain/types/offices';
import { useLocalized } from '@/i18n/public';

import { sameHolder } from './officesView';

const NOTE_MAX = 200;

/**
 * 317.9: the Chairman approves the excuse for the officer's most recent missed meeting
 * (`approve_excuse`), which ends the run. Mount it only while it is open.
 */
export function ApproveExcuseDialog({
  flag,
  term,
  onClose,
}: {
  flag: AbsenceFlag;
  term: OfficeTermView;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const minutes = useMinutes(flag.minutesIds[0] ?? null);
  const approve = useApproveExcuse();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const row = minutes.data?.attendance.find(
    (a) => a.status !== 'present' && !a.excuseApproved && sameHolder(a.person, term.holder),
  );

  const submit = async () => {
    if (!row) return;
    setError(null);
    try {
      await approve.mutateAsync({ attendanceId: row.id, note: note.trim() || null });
      toast.success(t('offices.flags.success'));
      onClose();
    } catch (caught) {
      const { key, params } = errorMessageKey(caught);
      setError(t(key, params));
    }
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('offices.flags.approveTitle')}
      description={text(term.holder.displayName)}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={!row || approve.isPending}>
            {approve.isPending ? <Spinner aria-hidden="true" /> : null}
            {t('offices.flags.submit')}
          </Button>
        </>
      }
    >
      {minutes.isError ? (
        <ErrorState
          error={minutes.error}
          onRetry={() => void minutes.refetch()}
          isRetrying={minutes.isRefetching}
          variant="section"
        />
      ) : !minutes.data ? (
        <FormSkeleton />
      ) : (
        <div className="flex flex-col gap-4">
          <FormErrorAlert message={error ?? undefined} />
          <p className="text-sm">{t('offices.flags.approveDescription')}</p>
          {row ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="excuse-note">{t('offices.flags.note')}</Label>
              <Textarea
                id="excuse-note"
                value={note}
                maxLength={NOTE_MAX}
                rows={3}
                aria-describedby="excuse-note-hint"
                onChange={(event) => setNote(event.target.value)}
              />
              <p id="excuse-note-hint" className="text-sm text-muted-foreground">
                {t('offices.flags.noteHint')}
              </p>
            </div>
          ) : (
            <InfoNotice tone="warning">{t('offices.flags.rowMissing')}</InfoNotice>
          )}
        </div>
      )}
    </ResponsiveDialog>
  );
}
