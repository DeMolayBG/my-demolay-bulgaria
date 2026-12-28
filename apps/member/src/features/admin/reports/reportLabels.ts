import { useTranslation } from 'react-i18next';

import type { MessageReport } from '@/domain';
import { useLocalized } from '@/i18n/public';

/** "Private conversation", "Chapter group: …" or "National group": never a person's name. */
export function useReportKindLabel() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  return (report: MessageReport): string => {
    if (report.kind === 'direct') return t('chatReports.list.direct');
    if (report.kind === 'national_group') return t('chatReports.list.nationalGroup');
    return t('chatReports.list.chapterGroup', {
      name: report.chapterName ? text(report.chapterName) : '',
    });
  };
}
