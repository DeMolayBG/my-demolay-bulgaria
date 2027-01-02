/**
 * The system administrators' read-only data screen (owner, 2027-01-02; migration 20260101986410).
 * One table key per browsable table; each has a fixed column list that SQL and the mock return
 * exactly (no secret or credential column is in any list). Pure TypeScript.
 */

export const DATA_TABLES = [
  'people',
  'members',
  'chapters',
  'parentLinks',
  'events',
  'posts',
  'duesCharges',
  'duesPayments',
  'donations',
  'invitations',
  'claims',
] as const;
export type DataTable = (typeof DATA_TABLES)[number];

/** How a cell is shown: `chapter` is a chapter id shown by name, `money` is in cents (EUR). */
export type DataCellKind =
  'text' | 'id' | 'date' | 'dateTime' | 'money' | 'bool' | 'chapter' | 'code';

export interface DataColumn {
  key: string;
  kind: DataCellKind;
}

const col = (key: string, kind: DataCellKind = 'text'): DataColumn => ({ key, kind });

/** The columns of each table, in display order. SQL returns exactly these keys. */
export const DATA_TABLE_COLUMNS: Record<DataTable, readonly DataColumn[]> = {
  people: [
    col('demId'),
    col('firstNameBg'),
    col('lastNameBg'),
    col('firstNameEn'),
    col('lastNameEn'),
    col('memberType', 'code'),
    col('diStatus'),
    col('chapterId', 'chapter'),
    col('birthDate', 'date'),
    col('email'),
    col('phone'),
    col('city'),
    col('country'),
    col('rolloutWave'),
    col('source', 'code'),
    col('claimedAt', 'dateTime'),
    col('claimedUserId', 'id'),
    col('createdAt', 'dateTime'),
    col('updatedAt', 'dateTime'),
    col('id', 'id'),
  ],
  members: [
    col('username'),
    col('demId'),
    col('firstNameBg'),
    col('lastNameBg'),
    col('firstNameEn'),
    col('lastNameEn'),
    col('memberType', 'code'),
    col('status', 'code'),
    col('statusReason'),
    col('statusChangedAt', 'dateTime'),
    col('chapterId', 'chapter'),
    col('email'),
    col('phone'),
    col('birthDate', 'date'),
    col('language', 'code'),
    col('joinedAt', 'date'),
    col('lastLoginAt', 'dateTime'),
    col('createdAt', 'dateTime'),
    col('userId', 'id'),
  ],
  chapters: [
    col('nameBg'),
    col('nameEn'),
    col('slug'),
    col('cityBg'),
    col('cityEn'),
    col('kind', 'code'),
    col('status', 'code'),
    col('foundedAt', 'date'),
    col('isFictional', 'bool'),
    col('createdAt', 'dateTime'),
    col('updatedAt', 'dateTime'),
    col('id', 'id'),
  ],
  parentLinks: [
    col('parentName'),
    col('childName'),
    col('chapterId', 'chapter'),
    col('source', 'code'),
    col('createdAt', 'dateTime'),
    col('endedAt', 'dateTime'),
    col('parentId', 'id'),
    col('childId', 'id'),
    col('id', 'id'),
  ],
  events: [
    col('titleBg'),
    col('titleEn'),
    col('kind', 'code'),
    col('category', 'code'),
    col('scope', 'code'),
    col('status', 'code'),
    col('chapterId', 'chapter'),
    col('startsAt', 'dateTime'),
    col('endsAt', 'dateTime'),
    col('locationBg'),
    col('capacity'),
    col('organizerName'),
    col('publishedAt', 'dateTime'),
    col('cancelledAt', 'dateTime'),
    col('createdAt', 'dateTime'),
    col('id', 'id'),
  ],
  posts: [
    col('titleBg'),
    col('titleEn'),
    col('status', 'code'),
    col('audienceScope', 'code'),
    col('chapterId', 'chapter'),
    col('authorName'),
    col('important', 'bool'),
    col('pinned', 'bool'),
    col('publishedAt', 'dateTime'),
    col('createdAt', 'dateTime'),
    col('id', 'id'),
  ],
  duesCharges: [
    col('subjectName'),
    col('demId'),
    col('chapterId', 'chapter'),
    col('cadence', 'code'),
    col('periodStart', 'date'),
    col('periodEnd', 'date'),
    col('dueDate', 'date'),
    col('amountCents', 'money'),
    col('state', 'code'),
    col('voidReason'),
    col('createdAt', 'dateTime'),
    col('id', 'id'),
  ],
  duesPayments: [
    col('subjectName'),
    col('demId'),
    col('chapterId', 'chapter'),
    col('ledger', 'code'),
    col('method', 'code'),
    col('amountCents', 'money'),
    col('receivedOn', 'date'),
    col('reference'),
    col('state', 'code'),
    col('voidReason'),
    col('recordedByName'),
    col('createdAt', 'dateTime'),
    col('id', 'id'),
  ],
  donations: [
    col('donorName'),
    col('named', 'bool'),
    col('kind', 'code'),
    col('method', 'code'),
    col('amountCents', 'money'),
    col('currency'),
    col('receivedOn', 'date'),
    col('createdAt', 'dateTime'),
    col('id', 'id'),
  ],
  invitations: [
    col('email'),
    col('firstName'),
    col('lastName'),
    col('demId'),
    col('kind', 'code'),
    col('memberType', 'code'),
    col('chapterId', 'chapter'),
    col('status', 'code'),
    col('inviterName'),
    col('preApproved', 'bool'),
    col('createdAt', 'dateTime'),
    col('expiresAt', 'dateTime'),
    col('acceptedAt', 'dateTime'),
    col('revokedAt', 'dateTime'),
    col('id', 'id'),
  ],
  claims: [
    col('name'),
    col('demId'),
    col('chapterId', 'chapter'),
    col('claimStep', 'code'),
    col('claimDelivery', 'code'),
    col('claimSendCount'),
    col('claimSentAt', 'dateTime'),
    col('claimDeliveredAt', 'dateTime'),
    col('claimConfirmedAt', 'dateTime'),
    col('claimedAt', 'dateTime'),
    col('claimedUserId', 'id'),
    col('id', 'id'),
  ],
};

/**
 * The filters of each table: by chapter (not for donations, where it would reveal an unnamed
 * donor's chapter) and by one status-like column with its values.
 */
export const DATA_TABLE_FILTERS: Record<
  DataTable,
  { chapter: boolean; statusColumn: string; statusValues: readonly string[] }
> = {
  people: {
    chapter: true,
    statusColumn: 'memberType',
    statusValues: ['active', 'senior', 'advisor'],
  },
  members: {
    chapter: true,
    statusColumn: 'status',
    statusValues: ['pending', 'active', 'suspended', 'expelled'],
  },
  chapters: { chapter: true, statusColumn: 'status', statusValues: ['active', 'inactive'] },
  parentLinks: { chapter: true, statusColumn: 'status', statusValues: ['active', 'ended'] },
  events: {
    chapter: true,
    statusColumn: 'status',
    statusValues: ['draft', 'published', 'cancelled'],
  },
  posts: {
    chapter: true,
    statusColumn: 'status',
    statusValues: ['draft', 'submitted', 'published', 'archived'],
  },
  duesCharges: { chapter: true, statusColumn: 'state', statusValues: ['open', 'void'] },
  duesPayments: { chapter: true, statusColumn: 'state', statusValues: ['valid', 'void'] },
  donations: { chapter: false, statusColumn: 'kind', statusValues: ['one_off', 'monthly'] },
  invitations: {
    chapter: true,
    statusColumn: 'status',
    statusValues: ['pending', 'accepted', 'revoked'],
  },
  claims: {
    chapter: true,
    statusColumn: 'claimStep',
    statusValues: ['confirm', 'photo', 'enrichment', 'chapter', 'questionnaire', 'done'],
  },
};

/** Rows per page, as on the other admin screens. */
export const DATA_BROWSE_PAGE_SIZE = 25;
/** Rows per export, as for the audit log. */
export const DATA_EXPORT_CAP = 5000;
/** The longest search text the server accepts. */
export const DATA_SEARCH_MAX = 100;

export type DataCell = string | number | boolean | null;
export type DataRow = Record<string, DataCell>;

/** The filter of a browse or export: every key is optional. */
export interface DataBrowseQuery {
  search?: string;
  chapterId?: string;
  status?: string;
}

export interface DataBrowsePage {
  table: DataTable;
  page: number;
  pageSize: number;
  total: number;
  /** Rows (of the whole filtered set) about a minor: the export then needs a confirmation. */
  minorRows: number;
  rows: DataRow[];
}

export interface DataExport {
  table: DataTable;
  total: number;
  /** More rows matched than the export cap. */
  truncated: boolean;
  minorRows: number;
  rows: DataRow[];
}
