import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { usePointsStatus } from '@/data/hooks';
import type { ID } from '@/domain';
import { paths } from '@/lib/routes';

/** A parent's link from the child's name to the child's points (M2k.3); only while the points are on. */
export function ChildPointsLink({ childId, name }: { childId: ID; name: string }) {
  const { t } = useTranslation();
  const status = usePointsStatus();
  if (status.data?.enabled !== true) return null;
  return (
    <Link
      className="ms-2 text-sm underline underline-offset-4 focus-ring"
      to={paths.pointsPerson(childId)}
      aria-label={t('points.person.titleOf', { name })}
    >
      {t('points.childLink')}
    </Link>
  );
}
