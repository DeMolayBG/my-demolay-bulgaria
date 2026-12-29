import { DownloadIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { useCan } from '@/auth';
import {
  DataTable,
  ErrorState,
  InfoNotice,
  PageHeader,
  PageStack,
  SectionCard,
  TableSkeleton,
  type DataTableColumn,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessageKey } from '@/data/errors';
import { useCampaignList, useExportCampaignList, useSetCampaignsEnabled } from '@/data/hooks';
import type { ID } from '@/domain';
import {
  CAMPAIGN_BANDS,
  CAMPAIGN_GIVING,
  type CampaignBand,
  type CampaignFilter,
  type CampaignGiving,
  type CampaignRow,
} from '@/domain/types/donations';
import { useMoney } from '@/features/dues/lib/money';
import { ChapterFilter } from '@/features/treasury/components/ChapterFilter';
import { Field } from '@/features/treasury/components/Field';
import { SELECT_CLASS } from '@/features/treasury/lib/fieldProps';
import { downloadBlob } from '@/features/treasury/lib/download';
import { toSofiaDateKey, useFormatters, useLocale, useLocalized } from '@/i18n/public';
import { clock } from '@/lib/clock';
import { paths } from '@/lib/routes';

import { BOM, campaignCsv } from '../lib/campaignCsv';

/**
 * `/donate/campaigns` (follow-up 2026-12-29): the people who agreed to be contacted about fundraising campaigns, for the
 * national readers of payments. Only adults and parents with a standing consent are listed; nobody else ever is. Filters
 * by chapter, giving, last donation and amount band; the CSV export is audited. The list and the consent stay off until a
 * system administrator switches them on, after the privacy notice describes the campaigns.
 */
export default function DonationCampaignsPage() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const { lang } = useLocale();
  const fmt = useFormatters();
  const money = useMoney();
  const admin = useCan('system.manage');
  const [chapterId, setChapterId] = useState<ID | null>(null);
  const [giving, setGiving] = useState<CampaignGiving>('all');
  const [lastAfter, setLastAfter] = useState('');
  const [lastBefore, setLastBefore] = useState('');
  const [band, setBand] = useState<CampaignBand>('any');
  const ids = { giving: useId(), after: useId(), before: useId(), band: useId() };

  const filter: CampaignFilter = {
    chapterId,
    giving,
    lastAfter: lastAfter || null,
    lastBefore: lastBefore || null,
    minTotalCents: CAMPAIGN_BANDS[band].min,
    maxTotalCents: CAMPAIGN_BANDS[band].max,
  };
  const list = useCampaignList(filter);
  const exportList = useExportCampaignList();
  const toggle = useSetCampaignsEnabled();

  const switchTo = async (enabled: boolean) => {
    try {
      await toggle.mutateAsync(enabled);
      toast.success(t(enabled ? 'donate.campaigns.switchedOn' : 'donate.campaigns.switchedOff'));
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      toast.error(t(key, params));
    }
  };

  const download = async () => {
    try {
      const result = await exportList.mutateAsync(filter);
      const csv = campaignCsv(
        result.rows,
        lang,
        (key) => t(`donate.campaigns.csv.${key}`),
        (yes) => (yes ? t('donate.report.yes') : t('donate.report.no')),
      );
      downloadBlob(
        new Blob([BOM + csv], { type: 'text/csv;charset=utf-8' }),
        `donation-campaigns-${toSofiaDateKey(clock.now())}.csv`,
      );
      toast.success(t('donate.campaigns.exported'));
    } catch (error) {
      const { key, params } = errorMessageKey(error);
      toast.error(t(key, params));
    }
  };

  const enabled = list.data?.enabled ?? false;
  const header = (
    <PageHeader
      title={t('donate.campaigns.title')}
      description={t('donate.campaigns.description')}
      backLink={{ to: paths.donationsReport(), label: t('donate.report.title') }}
      actions={
        enabled ? (
          <Button
            type="button"
            variant="outline"
            disabled={exportList.isPending || (list.data?.rows.length ?? 0) === 0}
            onClick={() => void download()}
          >
            <DownloadIcon aria-hidden="true" />
            {t('donate.campaigns.export')}
          </Button>
        ) : undefined
      }
    />
  );

  const switchControl = admin ? (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{t('donate.campaigns.switchNote')}</p>
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={toggle.isPending}
          onClick={() => void switchTo(!enabled)}
        >
          {enabled ? t('donate.campaigns.switchOff') : t('donate.campaigns.switchOn')}
        </Button>
      </div>
    </div>
  ) : null;

  if (list.isPending)
    return (
      <>
        {header}
        <TableSkeleton />
      </>
    );
  if (list.error)
    return (
      <>
        {header}
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      </>
    );

  if (!list.data.enabled)
    return (
      <>
        {header}
        <PageStack>
          <InfoNotice tone="neutral" title={t('donate.campaigns.off.title')}>
            {t('donate.campaigns.off.body')}
          </InfoNotice>
          {switchControl}
        </PageStack>
      </>
    );

  const columns: DataTableColumn<CampaignRow>[] = [
    {
      id: 'name',
      header: t('donate.campaigns.columns.name'),
      cell: (r) => text(r.name),
      mobile: 'title',
    },
    { id: 'email', header: t('donate.campaigns.columns.email'), cell: (r) => r.email ?? '' },
    {
      id: 'chapter',
      header: t('donate.campaigns.columns.chapter'),
      cell: (r) => text(r.chapterName),
    },
    {
      id: 'last',
      header: t('donate.campaigns.columns.last'),
      cell: (r) => (r.lastOn ? fmt.date(`${r.lastOn}T12:00:00Z`) : ''),
    },
    {
      id: 'total',
      header: t('donate.campaigns.columns.total'),
      cell: (r) => money.eur(r.totalCents),
      align: 'end',
    },
    {
      id: 'monthly',
      header: t('donate.campaigns.columns.monthly'),
      cell: (r) => (r.monthlyActive ? t('donate.report.yes') : t('donate.report.no')),
    },
    {
      id: 'consent',
      header: t('donate.campaigns.columns.consent'),
      cell: (r) => fmt.date(r.consentAt),
    },
  ];

  return (
    <>
      {header}
      <PageStack>
        <SectionCard title={t('donate.campaigns.filters.title')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <ChapterFilter value={chapterId} onChange={setChapterId} />
            <Field id={ids.giving} label={t('donate.campaigns.filters.giving')}>
              <select
                id={ids.giving}
                className={SELECT_CLASS}
                value={giving}
                onChange={(e) => setGiving(e.target.value as CampaignGiving)}
              >
                {CAMPAIGN_GIVING.map((g) => (
                  <option key={g} value={g}>
                    {t(`donate.campaigns.filters.givingOptions.${g}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={ids.band} label={t('donate.campaigns.filters.band')}>
              <select
                id={ids.band}
                className={SELECT_CLASS}
                value={band}
                onChange={(e) => setBand(e.target.value as CampaignBand)}
              >
                {(Object.keys(CAMPAIGN_BANDS) as CampaignBand[]).map((b) => (
                  <option key={b} value={b}>
                    {t(`donate.campaigns.filters.bands.${b}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field id={ids.after} label={t('donate.campaigns.filters.lastAfter')}>
              <Input
                id={ids.after}
                type="date"
                value={lastAfter}
                onChange={(e) => setLastAfter(e.target.value)}
              />
            </Field>
            <Field id={ids.before} label={t('donate.campaigns.filters.lastBefore')}>
              <Input
                id={ids.before}
                type="date"
                value={lastBefore}
                onChange={(e) => setLastBefore(e.target.value)}
              />
            </Field>
          </div>
        </SectionCard>
        <SectionCard title={t('donate.campaigns.count', { count: list.data.rows.length })} flush>
          <DataTable
            data={list.data.rows}
            columns={columns}
            getRowId={(r) => r.userId}
            caption={t('donate.campaigns.caption')}
            emptyState={
              <p className="p-4 text-sm text-muted-foreground">{t('donate.campaigns.empty')}</p>
            }
          />
        </SectionCard>
        {switchControl}
      </PageStack>
    </>
  );
}
