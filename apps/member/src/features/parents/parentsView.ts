import { PARENT_POST_LIMITS, type ParentPostKind, type ParentPostStatus } from '@/domain';

/**
 * The views of /parents (M2g.9), in the URL as `?view=`; `?new=1` opens the post form; `?post=<id>`
 * opens one post with its comments. `children` is a parent's phone-notification switches for linked
 * minors (M2j decision 7).
 */
export const PARENTS_VIEWS = ['feed', 'mine', 'children', 'library', 'review'] as const;
export type ParentsView = (typeof PARENTS_VIEWS)[number];

export interface ParentsQuery {
  view: ParentsView;
  newPost: boolean;
  /** One post's own page with its comments; null for the list views. */
  post?: string | null;
}

export interface ParentsAccess {
  canPost: boolean;
  canModerate: boolean;
}

/** The views a person may open: My posts and Your children for parents, To review for moderators. */
export function allowedParentsViews(access: ParentsAccess): ParentsView[] {
  return PARENTS_VIEWS.filter(
    (view) =>
      ((view !== 'mine' && view !== 'children') || access.canPost) &&
      (view !== 'review' || access.canModerate),
  );
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Reads the URL; an unknown or forbidden view falls back to the feed, `new` only for parents. */
export function parseParentsQuery(params: URLSearchParams, access: ParentsAccess): ParentsQuery {
  const raw = params.get('view');
  const allowed = allowedParentsViews(access);
  const view = allowed.find((value) => value === raw) ?? 'feed';
  const post = params.get('post');
  return {
    view,
    newPost: access.canPost && params.get('new') === '1',
    post: post && ID_PATTERN.test(post) ? post : null,
  };
}

/** Writes the URL query; the defaults are left out. */
export function serializeParentsQuery(query: ParentsQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.view !== 'feed') params.set('view', query.view);
  if (query.newPost) params.set('new', '1');
  if (query.post) params.set('post', query.post);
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
