import { LockIcon, RepeatIcon, UsersIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import type { EventKind } from '@/domain';
import { labelKeys } from '@/i18n/labels';

const ICONS = { public_ceremony: UsersIcon, closed_work: LockIcon, rehearsal: RepeatIcon } as const;

/**
 * The kind of event (owner follow-ups 2026-12-28): text and icon, never colour alone. `withHint` adds the line that says
 * who may come (on the detail page).
 */
export function EventKindBadge({
  kind,
  withHint = false,
}: {
  kind: EventKind;
  withHint?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = ICONS[kind];
  return (
    <>
      <Badge variant={kind === 'public_ceremony' ? 'outline' : 'neutral'}>
        <Icon aria-hidden="true" />
        {t(labelKeys.eventKind(kind))}
      </Badge>
      {withHint ? (
        <span className="text-sm text-muted-foreground">{t(labelKeys.eventKindHint(kind))}</span>
      ) : null}
    </>
  );
}
