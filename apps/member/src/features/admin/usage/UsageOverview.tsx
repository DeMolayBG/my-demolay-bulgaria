import { useTranslation } from 'react-i18next';

import { SectionCard } from '@/components/common';
import type { UsageOverview as UsageOverviewData } from '@/domain';
import { formatNumber, useLocale, useLocalized } from '@/i18n/public';

import { countryLabel, featureLabel } from './featureLabel';
import { UsageSeries } from './UsageSeries';

/** Tiles, the daily series and the three top lists. Every number is the real count (Decision 10). */
export function UsageOverview({ data }: { data: UsageOverviewData }) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const { text } = useLocalized();
  const n = (value: number) => formatNumber(value, lang);

  const tiles = [
    { key: 'logins', value: data.totals.logins },
    { key: 'users', value: data.totals.users },
    { key: 'events', value: data.totals.events },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((tile) => (
          <div key={tile.key} className="rounded-lg border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{t(`adminUsage.tiles.${tile.key}`)}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{n(tile.value)}</dd>
          </div>
        ))}
      </dl>
      <SectionCard title={t('adminUsage.series.title')} headingLevel={3}>
        <UsageSeries series={data.series} />
      </SectionCard>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <TopList
          title={t('adminUsage.top.features')}
          items={data.topFeatures.map((row) => ({
            key: row.key,
            label: featureLabel(row.key, t),
            detail: t('adminUsage.top.eventsUsers', { events: n(row.events), users: n(row.users) }),
          }))}
        />
        <TopList
          title={t('adminUsage.top.chapters')}
          items={data.topChapters.map((row) => ({
            key: row.chapterId ?? 'none',
            label: row.chapterName ? text(row.chapterName) : t('adminUsage.noChapter'),
            detail: t('adminUsage.top.loginsUsers', { logins: n(row.logins), users: n(row.users) }),
          }))}
        />
        <TopList
          title={t('adminUsage.top.cities')}
          items={data.topCities.map((row) => ({
            key: `${row.countryCode ?? ''}-${row.city ?? ''}`,
            label: `${row.city ?? t('adminUsage.unknown')}, ${countryLabel(row.countryCode, lang, t)}`,
            detail: t('adminUsage.top.loginsUsers', { logins: n(row.logins), users: n(row.users) }),
          }))}
        />
      </div>
    </div>
  );
}

function TopList({
  title,
  items,
}: {
  title: string;
  items: Array<{ key: string; label: string; detail: string }>;
}) {
  const { t } = useTranslation();
  return (
    <SectionCard title={title} headingLevel={3}>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('adminUsage.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.key} className="flex flex-wrap justify-between gap-x-3 text-sm">
              <span className="font-medium">{item.label}</span>
              <span className="text-muted-foreground tabular-nums">{item.detail}</span>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
