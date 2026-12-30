import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/common/PageHeader';

/** The enquiries from the public website (M5.7). Placeholder of the M5.0 shared commit; its item builds the page. */
export default function EnquiriesPage() {
  const { t } = useTranslation();
  return <PageHeader title={t('nav.enquiries')} />;
}
