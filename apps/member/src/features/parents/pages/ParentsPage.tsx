import { PlusIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useCan } from '@/auth';
import { PageHeader } from '@/components/common/PageHeader';
import { PageStack } from '@/components/common/Section';
import { SegmentedFilter } from '@/components/common/SegmentedFilter';
import { Button } from '@/components/ui/button';

import { MyParentPosts } from '../components/MyParentPosts';
import { ParentFeed } from '../components/ParentFeed';
import { MinorPushSwitches } from '../components/MinorPushSwitches';
import { ParentModerationQueue } from '../components/ParentModerationQueue';
import { ParentPostDetail } from '../components/ParentPostDetail';
import { ParentPostForm } from '../components/ParentPostForm';
import { ParentsLibrary } from '../components/ParentsLibrary';
import {
  allowedParentsViews,
  parseParentsQuery,
  serializeParentsQuery,
  type ParentsQuery,
} from '../parentsView';

/**
 * The parents' section (M2g.9): the published posts for everyone signed in, "New post" and My posts
 * for parents, the parents' files, and the review queue for moderators. The view and the open form
 * live in the URL (`?view=feed|mine|children|library|review`, `?new=1`); `?post=<id>` opens one post
 * with its comments; `children` holds a parent's phone-notification switches for linked minors.
 */
export default function ParentsPage() {
  const { t } = useTranslation();
  const canPost = useCan('parents.post');
  const canModerate = useCan('parents.moderate');
  const access = { canPost, canModerate };
  const [params, setParams] = useSearchParams();
  const query = parseParentsQuery(params, access);
  const views = allowedParentsViews(access);

  const update = (next: Partial<ParentsQuery>) =>
    setParams(serializeParentsQuery({ ...query, post: null, ...next }), { replace: true });

  return (
    <>
      <PageHeader
        title={t('nav.parents')}
        description={t('parents.description')}
        actions={
          canPost ? (
            <Button onClick={() => update({ newPost: true })}>
              <PlusIcon aria-hidden="true" />
              {t('parents.form.open')}
            </Button>
          ) : null
        }
      />
      <PageStack>
        {query.post ? (
          <ParentPostDetail id={query.post} />
        ) : (
          <>
            <SegmentedFilter
              label={t('parents.views.label')}
              value={query.view}
              onValueChange={(view) => update({ view })}
              options={views.map((value) => ({ value, label: t(`parents.views.${value}`) }))}
            />
            {query.view === 'feed' ? <ParentFeed /> : null}
            {query.view === 'mine' ? <MyParentPosts /> : null}
            {query.view === 'library' ? <ParentsLibrary canAdd={canPost} /> : null}
            {query.view === 'children' ? <MinorPushSwitches /> : null}
            {query.view === 'review' ? <ParentModerationQueue /> : null}
          </>
        )}
      </PageStack>
      {query.newPost ? <ParentPostForm onClose={() => update({ newPost: false })} /> : null}
    </>
  );
}
