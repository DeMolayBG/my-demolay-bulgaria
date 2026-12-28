import { useTranslation } from 'react-i18next';

import { SearchInput } from '@/components/common';

export interface FaqSearchProps {
  value: string;
  onChange: (value: string) => void;
  /** Matching questions, announced politely as the person types. */
  count: number;
}

export function FaqSearch({ value, onChange, count }: FaqSearchProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-1">
      <SearchInput
        value={value}
        onChange={onChange}
        label={t('faq.search')}
        showLabel
        placeholder={t('faq.searchPlaceholder')}
      />
      <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {value.trim() ? t('faq.results', { count }) : ''}
      </p>
    </div>
  );
}
