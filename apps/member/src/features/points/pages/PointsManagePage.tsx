import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/common/PageHeader';

/** The officers' points console (M2k.4). Placeholder of the M2k.0 shared commit; its item builds the page. */
export default function PointsManagePage() {
  const { t } = useTranslation();
  return <PageHeader title={t('shell.routes.chapterPointsManage')} />;
}
