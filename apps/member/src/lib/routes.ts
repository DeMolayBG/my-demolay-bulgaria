/**
 * Canonical routes. Use `paths.*()` to build links (never hand-write URLs) and ROUTE_PATTERNS
 * when declaring routes. Notification links stored in mock data use these paths too.
 * Access rules per route live in src/auth/routeAccess.ts.
 */

export const ADMIN_SECTIONS = [
  'members',
  'chapters',
  'content',
  'events',
  'roles',
  'permissions',
  'mappings',
  'translations',
  'audit',
  'sync',
  'people',
  'waves',
  'chapter-questionnaire',
  'usage',
  'reports',
  'data',
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export const ROUTE_PATTERNS = {
  login: '/login',
  forgotPassword: '/forgot-password',
  signup: '/signup',
  invite: '/invite/:token',
  home: '/',
  news: '/news',
  newsDetail: '/news/:postId',
  events: '/events',
  eventCreate: '/events/new',
  /** Any chapter member adds an event, no approval step (M2i). */
  eventAdd: '/events/add',
  /** Officers fill in the chapter's placeholder events (M2i). */
  eventsFill: '/events/fill',
  eventDetail: '/events/:eventId',
  eventEdit: '/events/:eventId/edit',
  eventAttendance: '/events/:eventId/attendance',
  chapter: '/chapter',
  chapterQuestionnaire: '/chapter/questionnaire',
  /** The chapter's officers, terms and history (M2e.2); a sibling of My Chapter, linked as a tab. */
  chapterOffices: '/chapter/offices',
  /** The brothers' points of the chapter (M2k.3): `?tab=table|terms`. */
  chapterPoints: '/chapter/points',
  /** The officers' points console (M2k.4): `?tab=record|proposals|close|inactive|plan`. */
  chapterPointsManage: '/chapter/points/manage',
  /** A brother's own points (M2k.3). */
  points: '/points',
  /** A brother's points, for a linked parent or a brother of the same chapter (M2k.3). */
  pointsPerson: '/points/:personId',
  /** The chapter meeting minutes (Протокол) and their attendance list (M2e.3, M2e.4). */
  minutes: '/minutes',
  minutesNew: '/minutes/new',
  minutesDetail: '/minutes/:minutesId',
  /** The legal documents; public, also open for a signed-in person (M2i). */
  legalIndex: '/legal',
  legalDocument: '/legal/:slug',
  /** Accept the current legal documents again (M2i). */
  acceptTerms: '/accept-terms',
  resources: '/resources',
  notifications: '/notifications',
  profile: '/profile',
  onboarding: '/onboarding',
  welcome: '/welcome',
  more: '/more',
  helpdesk: '/helpdesk',
  helpdeskQueue: '/helpdesk/queue',
  abroad: '/abroad',
  /** The parents' section: feed, own posts, parents' library, moderation (M2g.9). */
  parents: '/parents',
  search: '/search',
  officerWorkspace: '/workspace',
  content: '/content',
  contentCreate: '/content/new',
  contentEdit: '/content/:postId/edit',
  members: '/members',
  verification: '/verification',
  invitations: '/invitations',
  admin: '/admin',
  adminMembers: '/admin/members',
  adminChapters: '/admin/chapters',
  adminContent: '/admin/content',
  adminEvents: '/admin/events',
  adminRoles: '/admin/roles',
  adminPermissions: '/admin/permissions',
  adminMappings: '/admin/mappings',
  adminTranslations: '/admin/translations',
  adminAudit: '/admin/audit',
  adminSync: '/admin/sync',
  adminPeople: '/admin/people',
  adminWaves: '/admin/waves',
  /** What a member (or the parent of a minor) owes and how to pay (M2f). */
  dues: '/dues',
  /** The old debts of 2022 to 2026, kept apart from the dues (M2f). */
  duesOld: '/dues/old',
  /** Every signed-in account donates, one-off or monthly (owner, 2026-12-29). */
  donate: '/donate',
  /** The donation totals for payment.read.all holders (aggregates, no names). */
  donationsReport: '/donate/report',
  /** The donor's own receipt of one gift (follow-up 2026-12-29). */
  donationReceipt: '/donate/receipt/:paymentId',
  /** The fundraising campaign list: consenting adults and parents (follow-up 2026-12-29). */
  donationCampaigns: '/donate/campaigns',
  /** The treasurer's oversight pages (M2f). */
  treasury: '/treasury',
  /** One numbered payment receipt (M2f). */
  duesReceipt: '/dues/receipt/:paymentId',
  adminChapterQuestionnaire: '/admin/chapter-questionnaire',
  /** Usage analytics (M2g.4). */
  adminUsage: '/admin/usage',
  /** Private messages and group chats (M2h). */
  messages: '/messages',
  /** The reports queue of the system administrators (M2h). */
  adminReports: '/admin/reports',
  /** The system administrators' read-only data screen (owner 2027-01-02). */
  adminData: '/admin/data',
  /** The public application form for new members; no sign-in (M2h). */
  apply: '/apply',
  /** The chapter Chairman's applications (M2h). */
  applications: '/applications',
  applicationDetail: '/applications/:applicationId',
  /** Enquiries from the public website (M5.7): `?status=new|answered|closed&chapter=`. */
  enquiries: '/enquiries',
  enquiryDetail: '/enquiries/:enquiryId',
} as const;

export type RouteId = keyof typeof ROUTE_PATTERNS;
export const ROUTE_IDS = Object.keys(ROUTE_PATTERNS) as RouteId[];

const enc = encodeURIComponent;

function withQuery(path: string, query?: Record<string, string | undefined>): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export const paths = {
  login: (redirectTo?: string) => withQuery(ROUTE_PATTERNS.login, { redirect: redirectTo }),
  forgotPassword: () => ROUTE_PATTERNS.forgotPassword,
  signup: () => ROUTE_PATTERNS.signup,
  invite: (token: string) => `/invite/${enc(token)}`,
  home: () => ROUTE_PATTERNS.home,
  news: (query?: { feed?: string; q?: string }) => withQuery(ROUTE_PATTERNS.news, query),
  newsDetail: (postId: string) => `/news/${enc(postId)}`,
  events: (query?: { tab?: 'upcoming' | 'past' | 'drafts'; scope?: string; q?: string }) =>
    withQuery(ROUTE_PATTERNS.events, query),
  eventCreate: (query?: { day?: string }) => withQuery(ROUTE_PATTERNS.eventCreate, query),
  eventAdd: (query?: { day?: string }) => withQuery(ROUTE_PATTERNS.eventAdd, query),
  eventsFill: (query?: { e?: string }) => withQuery(ROUTE_PATTERNS.eventsFill, query),
  eventDetail: (eventId: string) => `/events/${enc(eventId)}`,
  eventEdit: (eventId: string) => `/events/${enc(eventId)}/edit`,
  eventAttendance: (eventId: string) => `/events/${enc(eventId)}/attendance`,
  chapter: () => ROUTE_PATTERNS.chapter,
  chapterQuestionnaire: () => ROUTE_PATTERNS.chapterQuestionnaire,
  /** `chapter` for an admin or a national officer; `office` highlights one office (317.9 flag). */
  chapterOffices: (query?: { chapter?: string; office?: string }) =>
    withQuery(ROUTE_PATTERNS.chapterOffices, query),
  chapterPoints: (query?: { tab?: 'table' | 'terms'; chapter?: string; term?: string }) =>
    withQuery(ROUTE_PATTERNS.chapterPoints, query),
  chapterPointsManage: (query?: {
    tab?: 'record' | 'proposals' | 'close' | 'inactive' | 'plan';
    chapter?: string;
  }) => withQuery(ROUTE_PATTERNS.chapterPointsManage, query),
  points: () => ROUTE_PATTERNS.points,
  /** `personId` is the brother's subject key: his registry record, or his account without one. */
  pointsPerson: (personId: string, query?: { term?: string }) =>
    withQuery(`/points/${enc(personId)}`, query),
  minutes: (query?: { chapter?: string }) => withQuery(ROUTE_PATTERNS.minutes, query),
  minutesNew: (query?: { chapter?: string }) => withQuery(ROUTE_PATTERNS.minutesNew, query),
  minutesDetail: (minutesId: string, query?: { tab?: string; chapter?: string }) =>
    withQuery(`/minutes/${enc(minutesId)}`, query),
  /** The administrator's review of one chapter's questionnaire answers. */
  adminChapterQuestionnaire: (chapterId?: string) =>
    withQuery(ROUTE_PATTERNS.adminChapterQuestionnaire, { chapter: chapterId }),
  legalIndex: () => ROUTE_PATTERNS.legalIndex,
  legalDocument: (slug: string) => `/legal/${enc(slug)}`,
  acceptTerms: (redirectTo?: string) => withQuery(ROUTE_PATTERNS.acceptTerms, { next: redirectTo }),
  resources: (query?: {
    category?: string;
    q?: string;
    view?: 'library' | 'mine' | 'review';
    scope?: 'national' | 'chapter';
    new?: '1';
  }) => withQuery(ROUTE_PATTERNS.resources, query),
  notifications: () => ROUTE_PATTERNS.notifications,
  profile: (section?: string) =>
    section ? `${ROUTE_PATTERNS.profile}#${section}` : ROUTE_PATTERNS.profile,
  more: () => ROUTE_PATTERNS.more,
  helpdesk: (query?: { ticket?: string }) => withQuery(ROUTE_PATTERNS.helpdesk, query),
  helpdeskQueue: (query?: { ticket?: string; status?: 'open' | 'answered' | 'closed' | 'all' }) =>
    withQuery(ROUTE_PATTERNS.helpdeskQueue, query),
  /** "DeMolay around the world": jurisdictions abroad and the Europe coordinator (M2g.6). */
  abroad: () => ROUTE_PATTERNS.abroad,
  /** The parents' section (M2g.9). */
  parents: (query?: {
    view?: 'feed' | 'mine' | 'children' | 'library' | 'review';
    new?: '1';
    /** One post with its comments (follow-up of M2h, 20260101985010). */
    post?: string;
  }) => withQuery(ROUTE_PATTERNS.parents, query),
  /** Usage dashboards (M2g.4); `user` opens the per-user drawer. */
  adminUsage: (query?: {
    from?: string;
    to?: string;
    view?: 'overview' | 'features' | 'chapters' | 'cities' | 'where' | 'users';
    chapter?: string;
    feature?: string;
    user?: string;
  }) => withQuery(ROUTE_PATTERNS.adminUsage, query),
  search: (query?: { q?: string }) => withQuery(ROUTE_PATTERNS.search, query),
  onboarding: (redirectTo?: string) =>
    withQuery(ROUTE_PATTERNS.onboarding, { redirect: redirectTo }),
  /** The first sign-in wizard of a claimed person (M2d); `redirectTo` is where to go afterwards. */
  welcome: (redirectTo?: string) => withQuery(ROUTE_PATTERNS.welcome, { redirect: redirectTo }),
  officerWorkspace: () => ROUTE_PATTERNS.officerWorkspace,
  content: (query?: { tab?: 'review' | 'mine' | 'all'; status?: string }) =>
    withQuery(ROUTE_PATTERNS.content, query),
  contentCreate: () => ROUTE_PATTERNS.contentCreate,
  contentEdit: (postId: string) => `/content/${enc(postId)}/edit`,
  members: (query?: { member?: string; q?: string }) => withQuery(ROUTE_PATTERNS.members, query),
  /** Member Management with the profile drawer open. */
  memberDetail: (userId: string) => withQuery(ROUTE_PATTERNS.members, { member: userId }),
  verification: () => ROUTE_PATTERNS.verification,
  /** The verification queue, minors tab: a minor and the linked parent reviewed together (M2d.8). */
  verificationMinors: () => withQuery(ROUTE_PATTERNS.verification, { view: 'minors' }),
  /** People registry with the person drawer open (M2d.6). */
  people: (query?: { person?: string; q?: string }) => withQuery(ROUTE_PATTERNS.adminPeople, query),
  invitations: () => ROUTE_PATTERNS.invitations,
  /** The payer page; `person` is the child a parent pays for. */
  dues: (query?: { person?: string }) => withQuery(ROUTE_PATTERNS.dues, query),
  duesOld: (query?: { person?: string }) => withQuery(ROUTE_PATTERNS.duesOld, query),
  donate: () => ROUTE_PATTERNS.donate,
  donationsReport: () => ROUTE_PATTERNS.donationsReport,
  donationReceipt: (paymentId: string) => `/donate/receipt/${enc(paymentId)}`,
  donationCampaigns: () => ROUTE_PATTERNS.donationCampaigns,
  duesReceipt: (paymentId: string) => `/dues/receipt/${enc(paymentId)}`,
  treasury: (query?: {
    tab?: 'overview' | 'members' | 'payments' | 'old' | 'settings';
    chapter?: string;
    person?: string;
  }) => withQuery(ROUTE_PATTERNS.treasury, query),
  /** Messages; `c` opens a conversation, `new` the new-message dialog, `view` filters the list (M2h). */
  messages: (query?: { c?: string; new?: '1'; view?: 'people' | 'groups' }) =>
    withQuery(ROUTE_PATTERNS.messages, query),
  adminReports: (query?: { status?: 'open' | 'closed'; report?: string }) =>
    withQuery(ROUTE_PATTERNS.adminReports, query),
  /** The read-only data screen: `table`, `q` (search), `chapter`, `status` and `page`. */
  adminData: (query?: {
    table?: string;
    q?: string;
    chapter?: string;
    status?: string;
    page?: string;
  }) => withQuery(ROUTE_PATTERNS.adminData, query),
  /** The public application form; `chapter` preselects a chapter (M2h). */
  apply: (query?: { chapter?: string }) => withQuery(ROUTE_PATTERNS.apply, query),
  applications: (query?: { status?: string; chapter?: string }) =>
    withQuery(ROUTE_PATTERNS.applications, query),
  applicationDetail: (applicationId: string) => `/applications/${enc(applicationId)}`,
  enquiries: (query?: { status?: 'new' | 'answered' | 'closed'; chapter?: string }) =>
    withQuery(ROUTE_PATTERNS.enquiries, query),
  enquiryDetail: (enquiryId: string) => `/enquiries/${enc(enquiryId)}`,
  admin: () => ROUTE_PATTERNS.admin,
  adminSection: (section: AdminSection) => `/admin/${section}`,
} as const;
