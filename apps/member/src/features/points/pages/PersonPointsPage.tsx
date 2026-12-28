import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/common/PageHeader';

/** A brother's points (M2k.3). Placeholder of the M2k.0 shared commit; its item builds the page. */
export default function PersonPointsPage() {
  const { t } = useTranslation();
  return <PageHeader title={t('shell.routes.points')} />;
}
