import { AlertTriangleIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

/** "Important" in text with an icon (never colour alone); placed before the pinned marker (M2j.2). */
export function ImportantMarker({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={cn('inline-flex items-center gap-1 font-bold text-destructive', className)}>
      <AlertTriangleIcon aria-hidden="true" className="size-3.5" />
      {t('important.marker')}
    </span>
  );
}
