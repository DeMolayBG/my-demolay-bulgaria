import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common';
import { useDataExport } from '@/data/hooks';
import type { DataBrowseQuery, DataTable } from '@/domain';
import { toCsv } from '@/domain/rules/csvWrite';
import { toSofiaDateKey } from '@/i18n/public';
import { clock } from '@/lib/clock';

import { downloadBlob } from '../audit/download';
import { buildDataCsvRows, dataCsvFilename, type CellContext } from './dataView';

const BOM = '\uFEFF';

export interface DataExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: DataTable;
  /** The current filter, without paging. */
  query: DataBrowseQuery;
  /** Rows that will be exported (the cap already applied). */
  total: number;
  /** Rows about minors in the current result: the confirmation then says so and the export is flagged. */
  minorRows: number;
  cellContext: CellContext;
}

/**
 * Confirms and runs the export. With minors' rows the dialog warns and its confirm button says so;
 * only then is `confirmMinors` sent, and the server refuses an export with minors' rows without it.
 * The CSV is built here, in the browser (formula-safe cells, a BOM for Cyrillic).
 */
export function DataExportDialog({
  open,
  onOpenChange,
  table,
  query,
  total,
  minorRows,
  cellContext,
}: DataExportDialogProps) {
  const { t } = useTranslation();
  const exportRows = useDataExport();
  const hasMinors = minorRows > 0;

  const confirm = async () => {
    const result = await exportRows.mutateAsync({ table, query, confirmMinors: hasMinors });
    const csv = BOM + toCsv(buildDataCsvRows(table, result.rows, cellContext));
    downloadBlob(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      dataCsvFilename(table, toSofiaDateKey(clock.now())),
    );
    toast.success(t('dataBrowser.export.done', { count: result.rows.length }));
    if (result.truncated) toast.info(t('dataBrowser.export.truncated'));
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('dataBrowser.export.title', { table: t(`dataBrowser.tables.${table}`) })}
      description={t('dataBrowser.export.description', { count: total })}
      confirmLabel={t(
        hasMinors ? 'dataBrowser.export.confirmMinors' : 'dataBrowser.export.confirm',
      )}
      pendingLabel={t('dataBrowser.export.pending')}
      variant={hasMinors ? 'destructive' : 'default'}
      onConfirm={confirm}
    >
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {hasMinors ? (
          <li className="font-medium">{t('dataBrowser.export.minors', { count: minorRows })}</li>
        ) : null}
        <li>{t('dataBrowser.export.cap')}</li>
        <li>{t('dataBrowser.export.personal')}</li>
        <li>{t('dataBrowser.export.recorded')}</li>
      </ul>
    </ConfirmDialog>
  );
}
