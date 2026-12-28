import {
  HistoryIcon,
  PencilLineIcon,
  ShieldCheckIcon,
  UserMinusIcon,
  UsersIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSubject } from '@/auth';
import { DataTable, EmptyState, type DataTableColumn } from '@/components/common';
import { InfoNotice } from '@/components/common/InfoNotice';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { useAbsenceFlags, useChapterOfficers } from '@/data/hooks';
import type { ID } from '@/domain';
import type { AbsenceFlag } from '@/domain/types/minutes';
import type { OfficeSlot, OfficeTermView } from '@/domain/types/offices';

import { ApproveExcuseDialog } from './ApproveExcuseDialog';
import { EndOfficeDialog } from './EndOfficeDialog';
import { OfficeHolderCell, OfficeStateBadge, OfficeTermRange, OfficeTitle } from './OfficeRow';
import { RecordOfficeDialog } from './RecordOfficeDialog';
import { TermHistoryDrawer } from './TermHistoryDrawer';
import {
  filledCount,
  flagOf,
  mayApproveExcuse,
  mayEnd,
  mayRecord,
  recordSubjectOf,
  slotState,
} from './officesView';

type Open =
  | { kind: 'record'; slot: OfficeSlot }
  | { kind: 'end'; term: OfficeTermView }
  | { kind: 'history'; slot: OfficeSlot }
  | { kind: 'excuse'; flag: AbsenceFlag; term: OfficeTermView }
  | null;

/**
 * The Offices panel of a chapter (M2e.2): the 23 chapter offices and the Chairman in the order of
 * the Протокол, each with holder, term and state; Record, End, History and Approve excuse for
 * those the rule allows.
 */
export function OfficesPanel({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const subject = useSubject();
  const who = recordSubjectOf(subject, chapterId);
  const query = useChapterOfficers(chapterId);
  const canSeeHistory = query.data?.canSeeHistory ?? false;
  const flags = useAbsenceFlags(chapterId, { enabled: canSeeHistory });
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const counts = query.data ? filledCount(query.data) : null;

  const columns: DataTableColumn<OfficeSlot>[] = [
    {
      id: 'office',
      header: t('offices.columns.office'),
      mobile: 'title',
      cell: (slot) => (
        <OfficeTitle code={slot.officeCode} flagged={!!flagOf(flags.data, slot.term?.id)} />
      ),
    },
    {
      id: 'holder',
      header: t('offices.columns.holder'),
      cell: (slot) => <OfficeHolderCell term={slot.term} />,
    },
    {
      id: 'term',
      header: t('offices.columns.term'),
      cell: (slot) => <OfficeTermRange term={slot.term} />,
    },
    {
      id: 'state',
      header: t('offices.columns.state'),
      cell: (slot) => <OfficeStateBadge state={slotState(slot)} />,
    },
    {
      id: 'actions',
      header: t('offices.columns.actions'),
      hideHeader: true,
      mobile: 'full',
      interactive: true,
      cell: (slot) => {
        const office = t(`offices.names.${slot.officeCode}`);
        const flag = flagOf(flags.data, slot.term?.id);
        return (
          <div className="flex flex-wrap gap-2">
            {mayRecord(who, slot.officeCode, chapterId) ? (
              <Button
                size="sm"
                variant={slot.term ? 'outline' : 'default'}
                aria-label={t('offices.actions.recordOffice', { office })}
                onClick={() => setOpen({ kind: 'record', slot })}
              >
                <PencilLineIcon aria-hidden="true" />
                {t('offices.actions.record')}
              </Button>
            ) : null}
            {slot.term && mayEnd(who, slot.officeCode) ? (
              <Button
                size="sm"
                variant="outline"
                aria-label={t('offices.actions.endOffice', { office })}
                onClick={() => setOpen({ kind: 'end', term: slot.term! })}
              >
                <UserMinusIcon aria-hidden="true" />
                {t('offices.actions.end')}
              </Button>
            ) : null}
            {flag && slot.term && mayApproveExcuse(who) ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOpen({ kind: 'excuse', flag, term: slot.term! })}
              >
                <ShieldCheckIcon aria-hidden="true" />
                {t('offices.actions.approveExcuse')}
              </Button>
            ) : null}
            {canSeeHistory ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('offices.actions.historyOf', { office })}
                onClick={() => setOpen({ kind: 'history', slot })}
              >
                <HistoryIcon aria-hidden="true" />
                {t('offices.actions.history')}
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <Section title={t('offices.title')} description={t('offices.description')}>
      <div className="flex flex-col gap-4">
        <p role="status" className="text-sm text-muted-foreground">
          {counts ? t('offices.count', counts) : ''}
        </p>
        <DataTable
          caption={t('offices.caption')}
          data={query.data?.slots}
          columns={columns}
          getRowId={(slot) => slot.officeCode}
          getRowLabel={(slot) => t(`offices.names.${slot.officeCode}`)}
          isLoading={query.isPending}
          error={query.error}
          onRetry={() => void query.refetch()}
          pageSize={30}
          emptyState={
            <EmptyState
              icon={UsersIcon}
              title={t('offices.emptyTitle')}
              description={t('offices.emptyDescription')}
            />
          }
        />
        <InfoNotice tone="neutral">{t('offices.treasurerNote')}</InfoNotice>
      </div>
      {open?.kind === 'record' ? (
        <RecordOfficeDialog
          chapterId={chapterId}
          rosterChapterId={chapterId}
          officeCode={open.slot.officeCode}
          current={open.slot.term}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'end' ? <EndOfficeDialog term={open.term} onClose={close} /> : null}
      {open?.kind === 'history' ? (
        <TermHistoryDrawer
          chapterId={chapterId}
          officeCode={open.slot.officeCode}
          onClose={close}
        />
      ) : null}
      {open?.kind === 'excuse' ? (
        <ApproveExcuseDialog flag={open.flag} term={open.term} onClose={close} />
      ) : null}
    </Section>
  );
}
