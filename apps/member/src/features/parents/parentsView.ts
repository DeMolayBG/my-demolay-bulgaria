import { PARENT_POST_LIMITS, type ParentPostKind, type ParentPostStatus } from '@/domain';

/** The views of /parents (M2g.9), in the URL as `?view=`; `?new=1` opens the post form. */
export const PARENTS_VIEWS = ['feed', 'mine', 'library', 'review'] as const;
export type ParentsView = (typeof PARENTS_VIEWS)[number];

export interface ParentsQuery {
  view: ParentsView;
  newPost: boolean;
}

export interface ParentsAccess {
  canPost: boolean;
  canModerate: boolean;
}

/** The views a person may open: My posts for parents, To review for moderators. */
export function allowedParentsViews(access: ParentsAccess): ParentsView[] {
  return PARENTS_VIEWS.filter(
    (view) => (view !== 'mine' || access.canPost) && (view !== 'review' || access.canModerate),
  );
}

/** Reads the URL; an unknown or forbidden view falls back to the feed, `new` only for parents. */
export function parseParentsQuery(params: URLSearchParams, access: ParentsAccess): ParentsQuery {
  const raw = params.get('view');
  const allowed = allowedParentsViews(access);
  const view = allowed.find((value) => value === raw) ?? 'feed';
  return { view, newPost: access.canPost && params.get('new') === '1' };
}

/** Writes the URL query; the defaults are left out. */
export function serializeParentsQuery(query: ParentsQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.view !== 'feed') params.set('view', query.view);
  if (query.newPost) params.set('new', '1');
  return params;
}

export const postKindLabelKey = (kind: ParentPostKind) => `parents.kinds.${kind}`;
export const postStatusLabelKey = (status: ParentPostStatus) => `parents.statuses.${status}`;

export const PARENT_FORM_LIMITS = PARENT_POST_LIMITS;

/** The form's field errors (i18n keys), empty when the input is valid. */
export function validateParentPost(input: { title: string; body: string }): {
  title?: string;
  body?: string;
} {
  const title = input.title.trim().length;
  const body = input.body.trim().length;
  const errors: { title?: string; body?: string } = {};
  if (title < PARENT_POST_LIMITS.titleMin || title > PARENT_POST_LIMITS.titleMax) {
    errors.title = 'parents.form.titleLength';
  }
  if (body < PARENT_POST_LIMITS.bodyMin || body > PARENT_POST_LIMITS.bodyMax) {
    errors.body = 'parents.form.bodyLength';
  }
  return errors;
}
