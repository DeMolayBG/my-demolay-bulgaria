import { VoteIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useFormatters } from '@/i18n/public';
import { clock } from '@/lib/clock';

/** "Poll, closes <date>" on a post card (M2j.3), or "Poll, closed" once it has closed. */
export function PollMarker({ closesAt }: { closesAt: string }) {
  const { t } = useTranslation();
  const { date } = useFormatters();
  const open = new Date(closesAt).getTime() > clock.now().getTime();
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <VoteIcon aria-hidden="true" className="size-3.5" />
      {open ? t('polls.card.open', { date: date(closesAt) }) : t('polls.card.closed')}
    </span>
  );
}
