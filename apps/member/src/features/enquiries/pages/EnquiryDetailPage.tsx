import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/common/PageHeader';

/** One enquiry (M5.7). Placeholder of the M5.0 shared commit; its item builds the page. */
export default function EnquiryDetailPage() {
  const { t } = useTranslation();
  return <PageHeader title={t('shell.routes.enquiryDetail')} />;
}
