import { useTranslation } from 'react-i18next';

import { PageHeader } from '@/components/common/PageHeader';

/** The chapter points table and the terms (M2k.3). Placeholder of the M2k.0 shared commit; its item builds the page. */
export default function ChapterPointsPage() {
  const { t } = useTranslation();
  return <PageHeader title={t('shell.routes.chapterPoints')} />;
}
