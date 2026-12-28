import { TrophyIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { useSubject } from '@/auth';
import { Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { usePersonPoints, usePointsStatus } from '@/data/hooks';
import type { ID } from '@/domain';
import { useFormatters } from '@/i18n/public';
import { paths } from '@/lib/routes';

/**
 * The My Chapter card (M2k.3): shown only while the feature is on, to a brother of the chapter. His own total for the
 * term and the way to the table. The console link is on the table page, for the officers.
 */
export function PointsChapterCard({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const subject = useSubject();
  const status = usePointsStatus();
  const enabled = status.data?.enabled === true;
  const scored = subject?.memberType === 'active' && subject.homeChapterId === chapterId;
  const mine = usePersonPoints(null, null, enabled && scored);
  if (!enabled || !subject || subject.homeChapterId !== chapterId) return null;
  return (
    <Section title={t('points.card.title')} description={t('points.card.description')}>
      {mine.data ? (
        <p className="text-sm font-medium">
          {t('points.card.mine', { total: fmt.number(mine.data.total) })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to={paths.chapterPoints()}>
            <TrophyIcon aria-hidden="true" />
            {t('points.card.open')}
          </Link>
        </Button>
        {scored ? (
          <Button asChild variant="outline">
            <Link to={paths.points()}>{t('points.card.myPage')}</Link>
          </Button>
        ) : null}
      </div>
    </Section>
  );
}
