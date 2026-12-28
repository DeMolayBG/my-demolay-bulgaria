import {
  CircleCheckIcon,
  CircleDashedIcon,
  ClockIcon,
  HistoryIcon,
  KeyRoundIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import type { OfficeCode, OfficeTermView } from '@/domain/types/offices';
import { useFormatters, useLocalized } from '@/i18n/public';

import { givesAccess, type SlotState } from './officesView';

const STATE_STYLE = {
  current: { variant: 'success', icon: CircleCheckIcon },
  holding_over: { variant: 'warning', icon: ClockIcon },
  vacant: { variant: 'neutral', icon: CircleDashedIcon },
  ended: { variant: 'outline', icon: HistoryIcon },
} as const;

/** The state of an office with an icon and text (never colour alone). */
export function OfficeStateBadge({ state }: { state: SlotState }) {
  const { t } = useTranslation();
  const { variant, icon: Icon } = STATE_STYLE[state];
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {t(`offices.states.${state}`)}
    </Badge>
  );
}

/** Office title with the "Gives access" tag and, when open, the 317.9 warning. */
export function OfficeTitle({ code, flagged }: { code: OfficeCode; flagged?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium">{t(`offices.names.${code}`)}</span>
      {givesAccess(code) ? (
        <Badge variant="outline">
          <KeyRoundIcon aria-hidden="true" />
          {t('offices.givesAccess')}
        </Badge>
      ) : null}
      {flagged ? (
        <span className="inline-flex items-center gap-1 text-sm font-medium text-warning-soft-foreground">
          <TriangleAlertIcon className="size-4 shrink-0" aria-hidden="true" />
          {t('offices.flags.warning')}
        </span>
      ) : null}
    </div>
  );
}

/** The holder's names, with the no-account line. */
export function OfficeHolderCell({ term }: { term: OfficeTermView | null }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  if (!term) return <span className="text-muted-foreground">{t('offices.states.vacant')}</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <span>{text(term.holder.displayName)}</span>
      {term.holder.hasAccount ? null : (
        <span className="text-sm text-muted-foreground">{t('offices.noAccount')}</span>
      )}
    </div>
  );
}

/** "from … to …" of a term. */
export function OfficeTermRange({
  term,
}: {
  term: Pick<OfficeTermView, 'startsOn' | 'endsOn'> | null;
}) {
  const { t } = useTranslation();
  const format = useFormatters();
  if (!term) return null;
  return (
    <span>
      {t('offices.termRange', { from: format.date(term.startsOn), to: format.date(term.endsOn) })}
    </span>
  );
}
