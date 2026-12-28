import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useSubject } from '@/auth';
import {
  ErrorState,
  InfoNotice,
  ListSkeleton,
  PageHeader,
  PageStack,
  ResponsiveTabs,
  type ResponsiveTab,
} from '@/components/common';
import { ForbiddenError } from '@/data/errors';
import { usePointsConsole, usePointsProposals, usePointsStatus } from '@/data/hooks';
import type { PointsConsole } from '@/domain';
import { paths } from '@/lib/routes';

import { PointsOff } from '../components/PointsOff';
import { TermLine } from '../components/TermLine';
import { capacityLabel } from '../lib/labels';
import { actsInConsole } from '../lib/useOfficerConsole';
import { InactiveTab } from '../manage/InactiveTab';
import { MonthsTab } from '../manage/MonthsTab';
import { PlanTab } from '../manage/PlanTab';
import { ProposalsTab } from '../manage/ProposalsTab';
import { RecordTab } from '../manage/RecordTab';

type Tab = 'record' | 'proposals' | 'close' | 'inactive' | 'plan';
const TABS: readonly Tab[] = ['record', 'proposals', 'close', 'inactive', 'plan'];

/**
 * `/chapter/points/manage` (M2k.4): the officers' console. The route opens to every points reader because a JC by
 * office term holds no role; the console answers with the caller's capacities, and a reader without one sees the
 * "only for the officers" state. The four record, propose, close and plan; the Chairman and the sysadmin vote.
 */
export default function PointsManagePage() {
  const { t } = useTranslation();
  const subject = useSubject();
  const [params, setParams] = useSearchParams();
  const status = usePointsStatus();
  const enabled = status.data?.enabled === true;
  const chapterId = params.get('chapter') ?? subject?.homeChapterId ?? null;
  const console = usePointsConsole(chapterId, enabled);
  const proposals = usePointsProposals(chapterId, enabled && actsInConsole(console.data));

  const header = (data?: PointsConsole) => (
    <PageHeader
      title={t('shell.routes.chapterPointsManage')}
      description={t('points.manage.description')}
      backLink={{
        to: paths.chapterPoints(
          params.get('chapter') ? { chapter: params.get('chapter') ?? '' } : undefined,
        ),
        label: t('points.person.back'),
      }}
      {...(data ? { meta: <TermLine term={data.term} /> } : {})}
    />
  );

  if (status.isPending || (enabled && console.isPending))
    return (
      <>
        {header()}
        <ListSkeleton />
      </>
    );
  if (!enabled && !status.error)
    return (
      <>
        {header()}
        <PointsOff />
      </>
    );
  const notOfficer =
    console.error instanceof ForbiddenError || (console.data && !actsInConsole(console.data));
  if (notOfficer)
    return (
      <>
        {header()}
        <InfoNotice tone="neutral" title={t('points.notOfficer.title')}>
          {t('points.notOfficer.body')}
        </InfoNotice>
      </>
    );
  if (status.error || console.error || !console.data)
    return (
      <>
        {header()}
        <ErrorState
          error={status.error ?? console.error}
          onRetry={() => {
            void status.refetch();
            void console.refetch();
          }}
        />
      </>
    );

  const data = console.data;
  const four = data.capacities.length > 0;
  const officers = four || data.isChairman;
  const waiting =
    proposals.data?.filter((p) => p.state === 'open' && p.mySeat !== null).length ?? 0;
  const tabs: ResponsiveTab<Tab>[] = [];
  if (four)
    tabs.push({
      value: 'record',
      label: t('points.manage.tabs.record'),
      content: <RecordTab console={data} />,
    });
  tabs.push({
    value: 'proposals',
    label: t('points.manage.tabs.proposals'),
    ...(waiting > 0 ? { count: waiting } : {}),
    content: <ProposalsTab console={data} />,
  });
  if (four || data.isSysadmin)
    tabs.push({
      value: 'close',
      label: t('points.manage.tabs.close'),
      content: <MonthsTab console={data} />,
    });
  if (officers)
    tabs.push({
      value: 'inactive',
      label: t('points.manage.tabs.inactive'),
      content: <InactiveTab chapterId={data.chapterId} />,
    });
  if (four)
    tabs.push({
      value: 'plan',
      label: t('points.manage.tabs.plan'),
      content: <PlanTab console={data} />,
    });

  const requested = params.get('tab') as Tab | null;
  const tab: Tab =
    requested && TABS.includes(requested) && tabs.some((x) => x.value === requested)
      ? requested
      : (tabs[0]?.value ?? 'proposals');
  const roles = [
    ...data.capacities.map((c) => capacityLabel(t, c)),
    ...(data.isChairman ? [capacityLabel(t, 'chairman')] : []),
    ...(data.isSysadmin ? [capacityLabel(t, 'sysadmin')] : []),
  ];

  return (
    <>
      {header(data)}
      <PageStack>
        <p className="text-sm">{t('points.manage.as', { list: roles.join(', ') })}</p>
        <ResponsiveTabs
          label={t('points.manage.tabs.label')}
          value={tab}
          onValueChange={(value) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.set('tab', value);
                return next;
              },
              { replace: true },
            )
          }
          contentClassName="pt-6"
          tabs={tabs}
        />
      </PageStack>
    </>
  );
}
