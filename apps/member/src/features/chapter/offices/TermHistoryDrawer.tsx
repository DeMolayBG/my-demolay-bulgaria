import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { useCan } from '@/auth';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { SideDrawer } from '@/components/common/SideDrawer';
import { useOfficeTerms } from '@/data/hooks';
import type { ID } from '@/domain';
import type { OfficeCode } from '@/domain/types/offices';
import { useFormatters, useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

import { OfficeStateBadge, OfficeTermRange } from './OfficeRow';

/** The terms of one office, newest first, with state, basis and recorder. */
export function TermHistoryDrawer({
  chapterId,
  officeCode,
  onClose,
}: {
  chapterId: ID | null;
  officeCode: OfficeCode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const format = useFormatters();
  const query = useOfficeTerms({ chapterId, officeCode, includeEnded: true });
  const readsMinutes = useCan('minutes.read', chapterId ? { chapterId } : undefined);
  const office = t(`offices.names.${officeCode}`);

  return (
    <SideDrawer
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('offices.actions.historyOf', { office })}
      description={t('offices.history.description')}
      size="md"
    >
      {query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
          variant="section"
        />
      ) : !query.data ? (
        <ListSkeleton />
      ) : query.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('offices.history.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {query.data.map((term) => (
            <li key={term.id} className="flex flex-col gap-1.5 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{text(term.holder.displayName)}</span>
                <OfficeStateBadge state={term.state} />
              </div>
              <OfficeTermRange term={term} />
              {term.closedOn ? (
                <span className="text-sm text-muted-foreground">
                  {t('offices.history.closedOn', { date: format.date(term.closedOn) })}
                </span>
              ) : null}
              {term.closeReason ? (
                <span className="text-sm text-muted-foreground">
                  {t(`offices.history.closeReasons.${term.closeReason}`)}
                </span>
              ) : null}
              {term.basis ? (
                <span className="text-sm">{t(`offices.history.basis.${term.basis}`)}</span>
              ) : null}
              {term.minutesId && readsMinutes ? (
                <Link
                  to={paths.minutesDetail(term.minutesId)}
                  className="text-sm font-medium text-primary underline underline-offset-4"
                >
                  {t('offices.history.openMinutes')}
                </Link>
              ) : null}
              {term.recordedBy ? (
                <span className="text-sm text-muted-foreground">
                  {t('offices.history.recordedBy', { name: text(term.recordedBy.displayName) })}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </SideDrawer>
  );
}
