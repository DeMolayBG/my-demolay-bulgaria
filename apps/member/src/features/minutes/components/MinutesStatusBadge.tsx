import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import type { MinutesStatus } from '@/domain/types/minutes';

const VARIANT = { draft: 'neutral', submitted: 'warning', approved: 'success' } as const;

/** Draft, waiting for approval or approved. */
export function MinutesStatusBadge({ status }: { status: MinutesStatus }) {
  const { t } = useTranslation();
  return <Badge variant={VARIANT[status]}>{t(`minutes.status.${status}`)}</Badge>;
}
