import type { EnquiryListFilter } from '@/data/repositories/enquiryRepository';
import type {
  AnnouncementFeedQuery,
  ApplicationFilter,
  AudienceInsightsQuery,
  AuditQuery,
  DataBrowseQuery,
  DataTable,
  EntityType,
  EventListQuery,
  ID,
  ManagedAnnouncementQuery,
  MemberListQuery,
  NotificationListQuery,
  PageQuery,
  ResourceListQuery,
  UsageDimension,
  UsageRange,
  RoleAssignmentQuery,
  SpecialAssignmentQuery,
  SyncExceptionQuery,
  TicketListQuery,
  TranslationTaskQuery,
} from '@/domain';
import type {
  DuesMembersQuery,
  DuesOverviewQuery,
  PaymentsJournalQuery,
} from '@/domain/types/dues';
import type { CampaignFilter, DonationReportQuery } from '@/domain/types/donations';
import type { MinutesQuery } from '@/domain/types/minutes';
import type { OfficeTermQuery } from '@/domain/types/offices';
import type { PersonQuery, WaveFilter, WaveNumber } from '@/domain/types/people';

/**
 * Stable, hierarchical query keys. Every key starts with ['mdb', <domain>] so a whole domain can be
 * invalidated with `queryKeys.<domain>.all`. Query objects are part of the key (TanStack hashes them
 * structurally, so `{}` and `{ search: undefined }` differ — pass normalised objects).
 */
const root = ['mdb'] as const;

export const queryKeys = {
  all: root,
  auth: {
    all: [...root, 'auth'] as const,
    session: () => [...root, 'auth', 'session'] as const,
    mfa: () => [...root, 'auth', 'mfa'] as const,
  },
  members: {
    all: [...root, 'members'] as const,
    me: () => [...root, 'members', 'me'] as const,
    list: (query: MemberListQuery) => [...root, 'members', 'list', query] as const,
    detail: (userId: ID) => [...root, 'members', 'detail', userId] as const,
    directory: (chapterId: ID) => [...root, 'members', 'directory', chapterId] as const,
    messages: () => [...root, 'members', 'messages'] as const,
  },
  chapters: {
    all: [...root, 'chapters'] as const,
    list: () => [...root, 'chapters', 'list'] as const,
    detail: (chapterId: ID) => [...root, 'chapters', 'detail', chapterId] as const,
    summaries: () => [...root, 'chapters', 'summaries'] as const,
  },
  posts: {
    all: [...root, 'posts'] as const,
    feed: (query: AnnouncementFeedQuery) => [...root, 'posts', 'feed', query] as const,
    managed: (query: ManagedAnnouncementQuery) => [...root, 'posts', 'managed', query] as const,
    detail: (postId: ID) => [...root, 'posts', 'detail', postId] as const,
    related: (postId: ID) => [...root, 'posts', 'related', postId] as const,
  },
  events: {
    all: [...root, 'events'] as const,
    list: (query: EventListQuery) => [...root, 'events', 'list', query] as const,
    detail: (eventId: ID) => [...root, 'events', 'detail', eventId] as const,
    publicSite: (eventId: ID) => [...root, 'events', 'publicSite', eventId] as const,
    myRsvp: (eventId: ID) => [...root, 'events', 'myRsvp', eventId] as const,
    participants: (eventId: ID) => [...root, 'events', 'participants', eventId] as const,
    totals: (eventId: ID) => [...root, 'events', 'totals', eventId] as const,
    attendance: (eventId: ID) => [...root, 'events', 'attendance', eventId] as const,
    attendanceGaps: () => [...root, 'events', 'attendanceGaps'] as const,
    prompts: () => [...root, 'events', 'prompts'] as const,
    obligatoryDayEvents: (year: number) =>
      [...root, 'events', 'obligatoryDayEvents', year] as const,
    obligatoryDayGuides: () => [...root, 'events', 'obligatoryDayGuides'] as const,
    obligatoryDayIdeasMine: () => [...root, 'events', 'obligatoryDayIdeas', 'mine'] as const,
    obligatoryDayIdeaQueue: () => [...root, 'events', 'obligatoryDayIdeas', 'queue'] as const,
  },
  resources: {
    all: [...root, 'resources'] as const,
    list: (query: ResourceListQuery) => [...root, 'resources', 'list', query] as const,
    detail: (resourceId: ID) => [...root, 'resources', 'detail', resourceId] as const,
    mine: () => [...root, 'resources', 'mine'] as const,
    pending: (chapterId: ID | null) => [...root, 'resources', 'pending', chapterId] as const,
  },
  notifications: {
    all: [...root, 'notifications'] as const,
    list: (query: NotificationListQuery) => [...root, 'notifications', 'list', query] as const,
    unreadCount: () => [...root, 'notifications', 'unreadCount'] as const,
    preferences: () => [...root, 'notifications', 'preferences'] as const,
  },
  audit: {
    all: [...root, 'audit'] as const,
    list: (query: AuditQuery) => [...root, 'audit', 'list', query] as const,
    entity: (entityType: EntityType, entityId: ID) =>
      [...root, 'audit', 'entity', entityType, entityId] as const,
    member: (userId: ID) => [...root, 'audit', 'member', userId] as const,
  },
  roles: {
    all: [...root, 'roles'] as const,
    definitions: () => [...root, 'roles', 'definitions'] as const,
    assignments: (query: RoleAssignmentQuery) => [...root, 'roles', 'assignments', query] as const,
    specialAssignments: (query: SpecialAssignmentQuery) =>
      [...root, 'roles', 'special', query] as const,
    mappings: () => [...root, 'roles', 'mappings'] as const,
    mappingPreview: (positionCode: string) =>
      [...root, 'roles', 'mappingPreview', positionCode] as const,
    positions: () => [...root, 'roles', 'positions'] as const,
  },
  sync: {
    all: [...root, 'sync'] as const,
    status: () => [...root, 'sync', 'status'] as const,
    jobs: () => [...root, 'sync', 'jobs'] as const,
    job: (jobId: ID) => [...root, 'sync', 'job', jobId] as const,
    exceptions: (query: SyncExceptionQuery) => [...root, 'sync', 'exceptions', query] as const,
  },
  translations: {
    all: [...root, 'translations'] as const,
    tasks: (query: TranslationTaskQuery) => [...root, 'translations', 'tasks', query] as const,
  },
  signup: {
    all: [...root, 'signup'] as const,
    options: () => [...root, 'signup', 'options'] as const,
  },
  verifications: {
    all: [...root, 'verifications'] as const,
    list: () => [...root, 'verifications', 'list'] as const,
  },
  invitations: {
    all: [...root, 'invitations'] as const,
    list: () => [...root, 'invitations', 'list'] as const,
    preview: (token: string) => [...root, 'invitations', 'preview', token] as const,
  },
  onboarding: {
    all: [...root, 'onboarding'] as const,
    mine: () => [...root, 'onboarding', 'mine'] as const,
    insights: (query: AudienceInsightsQuery) => [...root, 'onboarding', 'insights', query] as const,
  },
  chapterQuestionnaire: {
    all: [...root, 'chapterQuestionnaire'] as const,
    forms: () => [...root, 'chapterQuestionnaire', 'forms'] as const,
    overview: () => [...root, 'chapterQuestionnaire', 'overview'] as const,
    review: (chapterId: ID) => [...root, 'chapterQuestionnaire', 'review', chapterId] as const,
  },
  helpdesk: {
    all: [...root, 'helpdesk'] as const,
    lists: () => [...root, 'helpdesk', 'list'] as const,
    list: (query: TicketListQuery) => [...root, 'helpdesk', 'list', query] as const,
    detail: (ticketId: ID) => [...root, 'helpdesk', 'detail', ticketId] as const,
    queueCounts: () => [...root, 'helpdesk', 'queueCounts'] as const,
    europeCoordinator: () => [...root, 'helpdesk', 'europeCoordinator'] as const,
  },
  people: {
    all: [...root, 'people'] as const,
    lists: () => [...root, 'people', 'list'] as const,
    list: (query: PersonQuery) => [...root, 'people', 'list', query] as const,
    detail: (id: ID) => [...root, 'people', 'detail', id] as const,
    restricted: (id: ID) => [...root, 'people', 'restricted', id] as const,
    enrichment: (query: PageQuery) => [...root, 'people', 'enrichment', query] as const,
    chapter: (chapterId: ID, query: PageQuery) =>
      [...root, 'people', 'chapter', chapterId, query] as const,
  },
  dues: {
    all: [...root, 'dues'] as const,
    my: (person?: ID) => [...root, 'dues', 'my', person ?? 'self'] as const,
    overview: (query?: DuesOverviewQuery) => [...root, 'dues', 'overview', query ?? {}] as const,
    members: (query?: DuesMembersQuery) => [...root, 'dues', 'members', query ?? {}] as const,
    payments: (query?: PaymentsJournalQuery) => [...root, 'dues', 'payments', query ?? {}] as const,
    ledger: (person: ID) => [...root, 'dues', 'ledger', person] as const,
    receipt: (paymentId: ID) => [...root, 'dues', 'receipt', paymentId] as const,
  },
  waves: {
    all: [...root, 'waves'] as const,
    list: () => [...root, 'waves', 'list'] as const,
    preview: (wave: WaveNumber, filter?: WaveFilter) =>
      [...root, 'waves', 'preview', wave, filter ?? {}] as const,
  },
  claims: {
    all: [...root, 'claims'] as const,
    mine: () => [...root, 'claims', 'mine'] as const,
    enrichment: () => [...root, 'claims', 'enrichment'] as const,
    chapterOptions: () => [...root, 'claims', 'chapterOptions'] as const,
  },
  minors: {
    all: [...root, 'minors'] as const,
    list: () => [...root, 'minors', 'list'] as const,
  },
  legal: {
    all: [...root, 'legal'] as const,
    status: () => [...root, 'legal', 'status'] as const,
  },
  parents: {
    all: [...root, 'parents'] as const,
    feed: () => [...root, 'parents', 'feed'] as const,
    mine: () => [...root, 'parents', 'mine'] as const,
    pending: () => [...root, 'parents', 'pending'] as const,
    post: (id: string) => [...root, 'parents', 'post', id] as const,
    minorPush: () => [...root, 'parents', 'minorPush'] as const,
  },
  donations: {
    all: [...root, 'donations'] as const,
    my: () => [...root, 'donations', 'my'] as const,
    report: (query?: DonationReportQuery) => [...root, 'donations', 'report', query ?? {}] as const,
    receipt: (paymentId: string) => [...root, 'donations', 'receipt', paymentId] as const,
    donors: (query: string) => [...root, 'donations', 'donors', query] as const,
    campaigns: (filter?: CampaignFilter) =>
      [...root, 'donations', 'campaigns', filter ?? {}] as const,
  },
  tours: {
    all: [...root, 'tours'] as const,
    seen: () => [...root, 'tours', 'seen'] as const,
  },
  usage: {
    all: [...root, 'usage'] as const,
    overview: (range: UsageRange) => [...root, 'usage', 'overview', range] as const,
    breakdown: (dimension: UsageDimension, range: UsageRange, feature: string | null) =>
      [...root, 'usage', 'breakdown', dimension, range, feature] as const,
    user: (userId: ID, from: string, to: string) =>
      [...root, 'usage', 'user', userId, from, to] as const,
    recent: (limit: number) => [...root, 'usage', 'recent', limit] as const,
  },
  /** The read-only data screen (in memory only; never persisted). */
  dataBrowser: {
    all: [...root, 'dataBrowser'] as const,
    page: (table: DataTable, query: DataBrowseQuery, page: number) =>
      [...root, 'dataBrowser', table, query, page] as const,
  },
  /** Chapter governance (M2e). Keys carry ids and codes only, never names. */
  offices: {
    all: [...root, 'offices'] as const,
    officers: (chapterId: ID) => [...root, 'offices', 'officers', chapterId] as const,
    terms: (query: OfficeTermQuery) => [...root, 'offices', 'terms', query] as const,
  },
  minutes: {
    all: [...root, 'minutes'] as const,
    list: (query: MinutesQuery) => [...root, 'minutes', 'list', query] as const,
    detail: (id: ID) => [...root, 'minutes', 'detail', id] as const,
    flags: (chapterId: ID) => [...root, 'minutes', 'flags', chapterId] as const,
  },
  chapterSetup: {
    all: [...root, 'chapterSetup'] as const,
    gaps: (chapterId: ID) => [...root, 'chapterSetup', 'gaps', chapterId] as const,
  },
  engagement: {
    all: [...root, 'engagement'] as const,
    cap: (scope: string, chapterIds: readonly string[]) =>
      [...root, 'engagement', 'cap', scope, [...chapterIds].sort().join(',')] as const,
    ackStatus: (postId: string) => [...root, 'engagement', 'ackStatus', postId] as const,
    pendingAcks: () => [...root, 'engagement', 'pendingAcks'] as const,
    poll: (target: string, targetId: string) =>
      [...root, 'engagement', 'poll', target, targetId] as const,
    push: (endpoint: string | null) => [...root, 'engagement', 'push', endpoint ?? ''] as const,
  },
  /** Brothers' points (M2k). Every points write invalidates `points.all`. */
  points: {
    all: [...root, 'points'] as const,
    status: () => [...root, 'points', 'status'] as const,
    catalogue: () => [...root, 'points', 'catalogue'] as const,
    table: (chapterId: ID, termId: ID | null) =>
      [...root, 'points', 'table', chapterId, termId ?? ''] as const,
    person: (subjectId: ID | null, termId: ID | null) =>
      [...root, 'points', 'person', subjectId ?? 'me', termId ?? ''] as const,
    terms: (chapterId: ID) => [...root, 'points', 'terms', chapterId] as const,
    national: () => [...root, 'points', 'national'] as const,
    myRole: (chapterId: ID) => [...root, 'points', 'myRole', chapterId] as const,
    console: (chapterId: ID) => [...root, 'points', 'console', chapterId] as const,
    suggestions: (chapterId: ID) => [...root, 'points', 'suggestions', chapterId] as const,
    proposals: (chapterId: ID) => [...root, 'points', 'proposals', chapterId] as const,
    inactive: (chapterId: ID) => [...root, 'points', 'inactive', chapterId] as const,
    weekPlan: (chapterId: ID, weekStart: string) =>
      [...root, 'points', 'weekPlan', chapterId, weekStart] as const,
    cycles: (chapterId: ID) => [...root, 'points', 'cycles', chapterId] as const,
    leadLag: (chapterId: ID) => [...root, 'points', 'leadLag', chapterId] as const,
    eventActivity: (eventId: ID) => [...root, 'points', 'eventActivity', eventId] as const,
  },
  comments: {
    all: [...root, 'comments'] as const,
    list: (subjectType: string, subjectId: string) =>
      [...root, 'comments', 'list', subjectType, subjectId] as const,
    counts: (subjectType: string, ids: readonly string[]) =>
      [...root, 'comments', 'counts', subjectType, [...ids].sort().join(',')] as const,
  },
  applications: {
    all: [...root, 'applications'] as const,
    chapters: () => [...root, 'applications', 'chapters'] as const,
    list: (filter: ApplicationFilter = {}) => [...root, 'applications', 'list', filter] as const,
    detail: (id: ID) => [...root, 'applications', 'detail', id] as const,
    restricted: (id: ID) => [...root, 'applications', 'restricted', id] as const,
  },
  enquiries: {
    all: [...root, 'enquiries'] as const,
    lists: () => [...root, 'enquiries', 'list'] as const,
    list: (filter: EnquiryListFilter) => [...root, 'enquiries', 'list', filter] as const,
    detail: (id: ID) => [...root, 'enquiries', 'detail', id] as const,
  },
  faq: {
    all: [...root, 'faq'] as const,
    list: () => [...root, 'faq', 'list'] as const,
    listAll: () => [...root, 'faq', 'all'] as const,
    supportEmail: () => [...root, 'faq', 'supportEmail'] as const,
    welcome: () => [...root, 'faq', 'welcome'] as const,
  },
  chat: {
    all: [...root, 'chat'] as const,
    state: () => [...root, 'chat', 'state'] as const,
    list: () => [...root, 'chat', 'list'] as const,
    thread: (conversationId: string) => [...root, 'chat', 'thread', conversationId] as const,
    members: (conversationId: string) => [...root, 'chat', 'members', conversationId] as const,
    blocks: () => [...root, 'chat', 'blocks'] as const,
    people: (query: string) => [...root, 'chat', 'people', query] as const,
    reports: (status: string) => [...root, 'chat', 'reports', status] as const,
  },
} as const;

export type QueryDomain = Exclude<keyof typeof queryKeys, 'all'>;
