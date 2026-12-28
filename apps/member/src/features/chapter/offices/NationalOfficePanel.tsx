import { HistoryIcon, PencilLineIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSubject } from '@/auth';
import { ErrorState } from '@/components/common/ErrorState';
import { ListSkeleton } from '@/components/common/LoadingSkeletons';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { useOfficeTerms } from '@/data/hooks';
import type { ID } from '@/domain';

import { OfficeHolderCell, OfficeStateBadge, OfficeTermRange, OfficeTitle } from './OfficeRow';
import { RecordOfficeDialog } from './RecordOfficeDialog';
import { TermHistoryDrawer } from './TermHistoryDrawer';
import { mayRecord, recordSubjectOf } from './officesView';

/** The National Master Councillor (sysadmin only records it), under the chapter panel. */
export function NationalOfficePanel({ rosterChapterId }: { rosterChapterId: ID }) {
  const { t } = useTranslation();
  const subject = useSubject();
  const who = recordSubjectOf(subject, null);
  const query = useOfficeTerms({ chapterId: null, officeCode: 'nat_mc' });
  const [open, setOpen] = useState<'record' | 'history' | null>(null);
  const term = query.data?.find((x) => x.state !== 'ended') ?? null;

  return (
    <Section title={t('offices.national.title')} description={t('offices.national.description')}>
      {query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          isRetrying={query.isRefetching}
          variant="section"
        />
      ) : !query.data ? (
        <ListSkeleton />
      ) : (
        <div className="flex flex-col gap-3 rounded-md border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <OfficeTitle code="nat_mc" />
            <OfficeHolderCell term={term} />
            <OfficeTermRange term={term} />
            <OfficeStateBadge state={term ? term.state : 'vacant'} />
          </div>
          <div className="flex flex-wrap gap-2">
            {mayRecord(who, 'nat_mc', null) ? (
              <Button
                size="sm"
                aria-label={t('offices.actions.recordOffice', {
                  office: t('offices.names.nat_mc'),
                })}
                onClick={() => setOpen('record')}
              >
                <PencilLineIcon aria-hidden="true" />
                {t('offices.actions.record')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('offices.actions.historyOf', { office: t('offices.names.nat_mc') })}
              onClick={() => setOpen('history')}
            >
              <HistoryIcon aria-hidden="true" />
              {t('offices.actions.history')}
            </Button>
          </div>
        </div>
      )}
      {open === 'record' ? (
        <RecordOfficeDialog
          chapterId={null}
          rosterChapterId={rosterChapterId}
          officeCode="nat_mc"
          current={term}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open === 'history' ? (
        <TermHistoryDrawer chapterId={null} officeCode="nat_mc" onClose={() => setOpen(null)} />
      ) : null}
    </Section>
  );
}
