import { SettingsIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { ErrorState, ListSkeleton, Section } from '@/components/common';
import { Button } from '@/components/ui/button';
import { useFaq, useSupportEmail } from '@/data/hooks';
import { useLocale } from '@/i18n/public';

import { FaqItem } from './FaqItem';
import { FaqSearch } from './FaqSearch';
import { filterFaq } from './faqView';

export interface FaqListProps {
  query: string;
  onQueryChange: (value: string) => void;
  onRaiseTicket: () => void;
  /** Shown to help.manage holders. */
  onManage?: () => void;
}

/** "Help center": the questions in position order, a search with a live count, then "Raise a ticket". */
export function FaqList({ query, onQueryChange, onRaiseTicket, onManage }: FaqListProps) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const faq = useFaq();
  const email = useSupportEmail();
  const visible = useMemo(
    () => (faq.data ? filterFaq(faq.data, query, lang) : []),
    [faq.data, query, lang],
  );

  return (
    <Section
      title={t('faq.title')}
      description={t('faq.description')}
      actions={
        onManage ? (
          <Button variant="outline" onClick={onManage}>
            <SettingsIcon aria-hidden="true" />
            {t('faq.manage')}
          </Button>
        ) : undefined
      }
    >
      <FaqSearch value={query} onChange={onQueryChange} count={visible.length} />
      {faq.isPending ? (
        <ListSkeleton rows={4} label={t('faq.listLabel')} />
      ) : faq.error ? (
        <ErrorState error={faq.error} onRetry={() => void faq.refetch()} />
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('faq.none')}</p>
      ) : (
        <ul aria-label={t('faq.listLabel')} className="flex flex-col gap-2">
          {visible.map((item) => (
            <li key={item.id}>
              <FaqItem item={item} lang={lang} supportEmail={email.data ?? ''} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3">
        <span className="text-sm">{t('faq.notFound')}</span>
        <Button variant="secondary" onClick={onRaiseTicket}>
          {t('faq.raiseTicket')}
        </Button>
      </div>
    </Section>
  );
}
