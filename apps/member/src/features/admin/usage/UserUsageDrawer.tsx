import { useTranslation } from 'react-i18next';

import { ErrorState, KeyValueList, SideDrawer, useChapterName } from '@/components/common';
import { Skeleton } from '@/components/ui/skeleton';
import { useUserUsage } from '@/data/hooks';
import type { UsageRange } from '@/domain';
import { formatDateTime, formatNumber, useLocale, useLocalized } from '@/i18n/public';

import { countryLabel, featureLabel } from './featureLabel';

export interface UserUsageDrawerProps {
  /** `?user=` id, or null (closed). */
  userId: string | null;
  range: Pick<UsageRange, 'from' | 'to'>;
  onClose: () => void;
}

/**
 * One person's sign-ins (with the full address), the features used and the last visit. Opening it
 * is recorded in the audit log, and the drawer says so.
 */
export function UserUsageDrawer({ userId, range, onClose }: UserUsageDrawerProps) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const { text } = useLocalized();
  const chapterName = useChapterName();
  const detail = useUserUsage(userId, range);
  const data = detail.data;

  return (
    <SideDrawer
      open={userId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={data ? text(data.member.displayName) : t('adminUsage.drawer.title')}
      description={t('adminUsage.auditedNotice')}
    >
      {detail.isPending ? (
        <div className="flex flex-col gap-2" role="status" aria-label={t('common.states.loading')}>
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : detail.error ? (
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} variant="inline" />
      ) : data ? (
        <div className="flex flex-col gap-5">
          <KeyValueList
            items={[
              { label: t('adminUsage.drawer.chapter'), value: chapterName(data.chapterId) ?? '—' },
              {
                label: t('adminUsage.drawer.lastSeen'),
                value: data.lastSeenAt
                  ? formatDateTime(data.lastSeenAt, lang)
                  : t('adminUsage.drawer.never'),
              },
              {
                label: t('adminUsage.drawer.signIns'),
                value: formatNumber(data.sessions.length, lang),
              },
            ]}
          />
          <section className="flex flex-col gap-2">
            <h3 className="font-semibold">{t('adminUsage.drawer.features')}</h3>
            {data.features.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('adminUsage.empty')}</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {data.features.map((feature) => (
                  <li key={feature.key} className="flex justify-between gap-3">
                    <span>{featureLabel(feature.key, t)}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatNumber(feature.events, lang)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="font-semibold">{t('adminUsage.drawer.sessions')}</h3>
            {data.sessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('adminUsage.empty')}</p>
            ) : (
              <ul className="flex flex-col divide-y text-sm">
                {data.sessions.map((session) => (
                  <li key={session.startedAt} className="flex flex-col gap-0.5 py-2">
                    <span className="font-medium">{formatDateTime(session.startedAt, lang)}</span>
                    <span className="text-muted-foreground">
                      {`${session.city ?? t('adminUsage.unknown')}, ${countryLabel(session.countryCode, lang, t)}`}
                      {session.deviceClass
                        ? ` · ${t(`adminUsage.devices.${session.deviceClass}`)}`
                        : ''}
                    </span>
                    <span className="font-mono text-xs">
                      {t('adminUsage.drawer.ip', { ip: session.ip ?? t('adminUsage.unknown') })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </SideDrawer>
  );
}
