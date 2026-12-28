/**
 * Usage (`/admin/usage`, analytics.read): sign-ins and feature use over a period, by feature,
 * chapter, city and country, with the dot map. Holders of analytics.user.read also see the recent
 * sign-ins and the per-person drawer (`?user=`), both audited. Rendered inside AdminLayout, which
 * owns the page <h1>, so this page starts at <h2>. No export (Decision 13).
 */
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useCan } from '@/auth';
import {
  ErrorState,
  InfoNotice,
  PageSkeleton,
  PageStack,
  SearchInput,
  Section,
  SectionCard,
  SegmentedFilter,
} from '@/components/common';
import { Button } from '@/components/ui/button';
import { useMembers, useUsageBreakdown, useUsageOverview } from '@/data/hooks';
import { formatNumber, useLocale, useLocalized } from '@/i18n/public';

import { featureLabel } from '../usage/featureLabel';
import { UsageBreakdownTable } from '../usage/UsageBreakdownTable';
import { UsageFilters } from '../usage/UsageFilters';
import { UsageOverview } from '../usage/UsageOverview';
import { UsageWhereFrom } from '../usage/UsageWhereFrom';
import { UserUsageDrawer } from '../usage/UserUsageDrawer';
import {
  parseUsageQuery,
  serializeUsageQuery,
  toUsageRange,
  USAGE_VIEWS,
  type UsageUrlState,
  type UsageView,
} from '../usage/usageView';

const DIMENSION_OF = { features: 'feature', chapters: 'chapter', cities: 'city' } as const;

export default function AdminUsagePage() {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const [params, setParams] = useSearchParams();
  const state = useMemo(() => parseUsageQuery(params), [params]);
  const range = useMemo(() => toUsageRange(state), [state]);
  const canSeePeople = useCan('analytics.user.read');

  const update = (patch: Partial<UsageUrlState>, options?: { replace?: boolean }) => {
    setParams(serializeUsageQuery({ ...state, ...patch }), { replace: true, ...options });
  };
  const openUser = (user: string) => update({ user }, { replace: false });

  const views = USAGE_VIEWS.filter((view) => view !== 'users' || canSeePeople);
  const view: UsageView = views.includes(state.view) ? state.view : 'overview';
  const overview = useUsageOverview(range);

  const breakdownView = view === 'features' || view === 'chapters' || view === 'cities';
  const dimension = breakdownView ? DIMENSION_OF[view] : 'feature';
  const featureSplit = view === 'features' && state.feature !== null;
  const breakdown = useUsageBreakdown(
    featureSplit ? 'chapter' : dimension,
    range,
    featureSplit ? state.feature : null,
    { enabled: breakdownView },
  );

  const resultCount = breakdownView
    ? breakdown.data?.rows.length
    : view === 'overview'
      ? overview.data?.series.length
      : undefined;

  return (
    <>
      <Section title={t('nav.admin.usage')} description={t('adminUsage.description')}>
        <PageStack>
          <InfoNotice>{t('adminUsage.retention')}</InfoNotice>
          <UsageFilters
            key={`${range.from}-${range.to}`}
            range={range}
            includeMinors={range.includeMinors ?? true}
            onChange={(patch) => update(patch)}
          />
          <SegmentedFilter
            label={t('adminUsage.views.label')}
            value={view}
            onValueChange={(next) => update({ view: next, feature: null })}
            options={views.map((value) => ({ value, label: t(`adminUsage.views.${value}`) }))}
          />
          <p role="status" className="text-sm text-muted-foreground">
            {resultCount === undefined
              ? ''
              : view === 'overview'
                ? t('adminUsage.countDays', {
                    count: resultCount,
                    users: formatNumber(overview.data?.totals.users ?? 0, lang),
                  })
                : t('adminUsage.countRows', { count: resultCount })}
          </p>

          {view === 'overview' ? (
            overview.isPending ? (
              <PageSkeleton variant="dashboard" />
            ) : overview.error ? (
              <ErrorState
                error={overview.error}
                onRetry={() => void overview.refetch()}
                variant="section"
              />
            ) : overview.data ? (
              <UsageOverview data={overview.data} />
            ) : null
          ) : null}

          {breakdownView ? (
            <div className="flex flex-col gap-3">
              {featureSplit ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    {t('adminUsage.featureSplit', { feature: featureLabel(state.feature, t) })}
                  </h3>
                  <Button variant="outline" size="sm" onClick={() => update({ feature: null })}>
                    {t('adminUsage.allFeatures')}
                  </Button>
                </div>
              ) : null}
              <UsageBreakdownTable
                dimension={featureSplit ? 'chapter' : dimension}
                caption={t(`adminUsage.views.${view}`)}
                rows={breakdown.data?.rows}
                isLoading={breakdown.isPending}
                error={breakdown.error}
                onRetry={() => void breakdown.refetch()}
                onOpenFeature={
                  featureSplit ? undefined : (feature) => update({ feature }, { replace: false })
                }
              />
            </div>
          ) : null}

          {view === 'where' ? (
            <UsageWhereFrom range={range} geo={overview.data?.geo} onOpenUser={openUser} />
          ) : null}

          {view === 'users' && canSeePeople ? <UserSearch onOpenUser={openUser} /> : null}
        </PageStack>
      </Section>
      {canSeePeople ? (
        <UserUsageDrawer
          userId={state.user}
          range={range}
          onClose={() => update({ user: null }, { replace: true })}
        />
      ) : null}
    </>
  );
}

function UserSearch({ onOpenUser }: { onOpenUser: (userId: string) => void }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const [search, setSearch] = useState('');
  const term = search.trim();
  const members = useMembers({ search: term, pageSize: 10 }, { enabled: term.length >= 2 });
  const items = term.length >= 2 ? (members.data?.items ?? []) : [];

  return (
    <SectionCard
      title={t('adminUsage.users.title')}
      description={t('adminUsage.auditedNotice')}
      headingLevel={3}
    >
      <div className="flex flex-col gap-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          label={t('adminUsage.users.search')}
          showLabel
        />
        <p role="status" className="text-sm text-muted-foreground">
          {term.length >= 2 && members.data
            ? t('adminUsage.users.found', { count: items.length })
            : ''}
        </p>
        {members.error ? (
          <ErrorState
            error={members.error}
            onRetry={() => void members.refetch()}
            variant="inline"
          />
        ) : null}
        <ul className="flex flex-col gap-1" aria-label={t('adminUsage.users.results')}>
          {items.map((member) => (
            <li key={member.userId}>
              <Button
                variant="link"
                className="h-auto p-0"
                onClick={() => onOpenUser(member.userId)}
              >
                {text(member.displayName)}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </SectionCard>
  );
}
