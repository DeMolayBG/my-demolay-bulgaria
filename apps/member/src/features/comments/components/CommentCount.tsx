import { MessageSquareIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** The number of visible comments on a feed card (M2h.8). Nothing for zero or an unknown count. */
export function CommentCount({ count }: { count: number | undefined }) {
  const { t } = useTranslation();
  if (!count) return null;
  return (
    <span className="inline-flex items-center gap-1 text-muted-foreground">
      <MessageSquareIcon aria-hidden="true" className="size-3.5" />
      {t('comments.count', { count })}
    </span>
  );
}
