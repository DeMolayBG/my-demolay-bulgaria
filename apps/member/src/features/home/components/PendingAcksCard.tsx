import { CircleCheckBigIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { DateTime } from '@/components/common/DateDisplay';
import { usePendingAcks } from '@/data/hooks';
import { ImportantMarker } from '@/features/news/components/ImportantMarker';
import { useLocalized } from '@/i18n/public';
import { paths } from '@/lib/routes';

/** Home: the posts that still wait for the reader's confirmation (M2j.2); hidden when there are none. */
export function PendingAcksCard({ enabled = true }: { enabled?: boolean }) {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const { data } = usePendingAcks({ enabled });
  if (!data || data.length === 0) return null;
  return (
    <section
      aria-labelledby="pending-acks"
      className="mb-8 flex flex-col gap-3 rounded-lg border border-l-4 border-l-primary bg-card p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <CircleCheckBigIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="flex flex-col gap-1">
          <h2 id="pending-acks" className="font-sans text-base font-bold">
            {t('ack.home.title')}
          </h2>
          <p className="text-sm text-muted-foreground">{t('ack.home.description')}</p>
        </div>
      </div>
      <ul className="flex flex-col divide-y">
        {data.map((item) => (
          <li
            key={item.postId}
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2"
          >
            <span className="flex flex-wrap items-baseline gap-x-2">
              {item.important ? <ImportantMarker className="text-sm" /> : null}
              <Link
                to={paths.newsDetail(item.postId)}
                className="font-medium underline-offset-4 hover:underline"
              >
                {text(item.title)}
              </Link>
            </span>
            <DateTime
              value={item.publishedAt}
              format="relative"
              className="text-sm text-muted-foreground"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
