import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { usePolicy } from '@/auth';
import { ErrorState } from '@/components/common/ErrorState';
import { DetailSkeleton } from '@/components/common/LoadingSkeletons';
import { PageHeader } from '@/components/common/PageHeader';
import { PermissionDenied } from '@/components/common/PermissionDenied';
import { PageStack } from '@/components/common/Section';
import { useChapters, useCurrentMember } from '@/data/hooks';
import { useLocalized } from '@/i18n/public';

import { ChapterSwitcher } from '../components/ChapterSwitcher';
import { NationalOfficePanel } from '../offices/NationalOfficePanel';
import { OfficesPanel } from '../offices/OfficesPanel';

/**
 * `/chapter/offices` (M2e.2): the officers of the home chapter; people who read several chapters
 * pick one (`?chapter=`). The national office shows under it for national readers.
 */
export default function ChapterOfficesPage() {
  const { t } = useTranslation();
  const { text } = useLocalized();
  const policy = usePolicy();
  const [params, setParams] = useSearchParams();
  const allowed = policy.can('chapter.read');
  const me = useCurrentMember({ enabled: allowed });
  const chapters = useChapters({ enabled: allowed });

  if (!allowed) return <PermissionDenied />;

  const readable = (chapters.data ?? []).filter(
    (c) => (c.kind ?? 'chapter') === 'chapter' && policy.can('chapter.read', { chapterId: c.id }),
  );
  const requested = params.get('chapter');
  const home = me.data?.chapterId ?? null;
  const selected =
    requested && readable.some((c) => c.id === requested)
      ? requested
      : home && readable.some((c) => c.id === home)
        ? home
        : (readable[0]?.id ?? null);
  const national = policy.can('chapter.read', { chapterId: null, level: 'national' });
  const failed = [me, chapters].find((q) => q.isError);

  const choose = (chapterId: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (chapterId === home) next.delete('chapter');
        else next.set('chapter', chapterId);
        next.delete('office');
        return next;
      },
      { replace: true },
    );

  return (
    <>
      <PageHeader
        title={t('offices.title')}
        description={t('offices.description')}
        documentTitle={t('offices.title')}
      />
      <PageStack>
        {failed ? (
          <ErrorState
            error={failed.error}
            onRetry={() => {
              void me.refetch();
              void chapters.refetch();
            }}
          />
        ) : me.isPending || chapters.isPending || !selected ? (
          <DetailSkeleton />
        ) : (
          <>
            {readable.length > 1 ? (
              <ChapterSwitcher
                value={selected}
                options={readable.map((c) => ({ id: c.id, label: text(c.name) }))}
                onChange={choose}
              />
            ) : null}
            <OfficesPanel key={selected} chapterId={selected} />
            {national ? <NationalOfficePanel rosterChapterId={selected} /> : null}
          </>
        )}
      </PageStack>
    </>
  );
}
