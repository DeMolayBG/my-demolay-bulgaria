import { ConflictError, ForbiddenError, ValidationError } from '@/data/errors';
import type { DataBrowserRepository } from '@/data/repositories';
import { appendAudit, db, mockCall, requireSubject } from '@/data/store';
import {
  DATA_BROWSE_PAGE_SIZE,
  DATA_EXPORT_CAP,
  DATA_SEARCH_MAX,
  DATA_TABLES,
  type DataBrowseQuery,
  type DataRow,
  type DataTable,
  type ID,
  type Subject,
} from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { ageOn } from '@/domain/rules/members';
import { can } from '@/auth/policy';
import { clock } from '@/lib/clock';

/**
 * The read-only data screen — emulates `public.data_browse` and `public.data_browse_export` of
 * migration 20260101986410: the same gate, table keys, column lists, filters, order, page size,
 * export cap, minors rule and audit rows. Nothing here writes data except the audit row.
 */

interface Built {
  row: DataRow;
  minor: boolean;
  /** The text the search looks in. */
  haystack: Array<string | null | undefined>;
  chapterId: ID | null;
  status: string | null;
}

function gate(subject: Subject): void {
  if (!can(subject, 'data.browse')) throw new ForbiddenError('permission_denied', 'data.browse');
}

/** SQL's internal.data_browse_minor: an active member (or unknown type) under 18 or of unknown age. */
function isMinor(memberType: string | null | undefined, birthDate: string | null | undefined) {
  if ((memberType ?? 'active') !== 'active') return false;
  const age = ageOn(birthDate ?? null, clock.now());
  return age === null || age < DB_LIMITS.ADULT_AGE;
}

const memberName = (userId: ID | null | undefined): string | null => {
  if (!userId) return null;
  const name = db.get('members', userId)?.displayName;
  return name ? name.bg || name.en : null;
};

const personName = (p: {
  firstNameBg: string | null;
  firstNameEn: string;
  lastNameBg: string | null;
  lastNameEn: string;
}) => `${p.firstNameBg ?? p.firstNameEn} ${p.lastNameBg ?? p.lastNameEn}`;

const byText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '\uffff').localeCompare(b ?? '\uffff', 'bg');
const desc = (a: string | null | undefined, b: string | null | undefined) =>
  (b ?? '').localeCompare(a ?? '');

function duesSubject(subjectId: ID) {
  const ledger = db.get('duesLedger', 'ledger')?.state;
  const person = ledger?.people.find((p) => p.id === subjectId);
  const member = db.get('members', person?.claimedUserId ?? subjectId);
  return {
    name: person ? person.nameBg || person.nameEn : memberName(subjectId),
    demId: person?.demId ?? member?.demId ?? null,
    chapterId: person?.chapterId ?? member?.chapterId ?? null,
    minor: isMinor(
      person?.memberType ?? member?.memberType,
      person?.birthDate ?? member?.private.birthDate,
    ),
  };
}

function build(table: DataTable): Built[] {
  switch (table) {
    case 'people':
      return db
        .list('personRecords')
        .map((p) => ({
          row: {
            id: p.id,
            demId: p.demId,
            firstNameBg: p.firstNameBg,
            lastNameBg: p.lastNameBg,
            firstNameEn: p.firstNameEn,
            lastNameEn: p.lastNameEn,
            memberType: p.memberType,
            diStatus: p.diStatus,
            chapterId: p.chapterId,
            birthDate: p.birthDate,
            email: p.email,
            phone: p.phone,
            city: p.city,
            country: p.country,
            rolloutWave: p.rolloutWave,
            claimedUserId: p.claimedUserId,
            claimedAt: p.claimedAt,
            source: p.source,
            createdAt: p.createdAt,
            updatedAt: p.updatedAt,
          },
          minor: isMinor(p.memberType, p.birthDate),
          haystack: [
            p.demId,
            p.firstNameBg,
            p.lastNameBg,
            p.firstNameEn,
            p.lastNameEn,
            p.email,
            p.phone,
          ],
          chapterId: p.chapterId,
          status: p.memberType,
        }))
        .sort(
          (a, b) =>
            byText(a.row.lastNameBg, b.row.lastNameBg) ||
            byText(a.row.firstNameBg, b.row.firstNameBg),
        );
    case 'members':
      return db
        .list('members')
        .map((m) => {
          const user = db.get('users', m.userId);
          return {
            row: {
              userId: m.userId,
              username: user?.username ?? null,
              demId: m.demId,
              firstNameBg: m.firstName.bg,
              lastNameBg: m.lastName.bg,
              firstNameEn: m.firstName.en,
              lastNameEn: m.lastName.en,
              memberType: m.memberType,
              status: user?.status ?? null,
              statusReason: null,
              statusChangedAt: null,
              chapterId: m.chapterId,
              email: m.private.email,
              phone: m.private.phone,
              birthDate: m.private.birthDate,
              language: m.language ?? 'bg',
              joinedAt: m.joinedAt,
              lastLoginAt: user?.lastLoginAt ?? null,
              createdAt: user?.createdAt ?? null,
            },
            minor: isMinor(m.memberType, m.private.birthDate),
            haystack: [
              user?.username,
              m.demId,
              m.firstName.bg,
              m.lastName.bg,
              m.firstName.en,
              m.lastName.en,
              m.private.email,
              m.private.phone,
            ],
            chapterId: m.chapterId,
            status: user?.status ?? null,
          };
        })
        .sort(
          (a, b) =>
            byText(a.row.lastNameBg, b.row.lastNameBg) ||
            byText(a.row.firstNameBg, b.row.firstNameBg),
        );
    case 'chapters':
      return db
        .list('chapters')
        .map((c) => ({
          row: {
            id: c.id,
            slug: c.slug,
            nameBg: c.name.bg,
            nameEn: c.name.en,
            cityBg: c.city.bg,
            cityEn: c.city.en,
            kind: c.kind ?? 'chapter',
            status: c.status,
            foundedAt: c.foundedAt,
            isFictional: c.isFictional,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
          },
          minor: false,
          haystack: [c.slug, c.name.bg, c.name.en, c.city.bg, c.city.en],
          chapterId: c.id,
          status: c.status,
        }))
        .sort((a, b) => byText(a.row.nameBg, b.row.nameBg));
    case 'parentLinks':
      return db
        .list('members')
        .filter((m) => m.memberType === 'parent')
        .flatMap((parent) =>
          parent.linkedMemberIds.map((childId) => {
            const child = db.get('members', childId);
            return {
              row: {
                id: `${parent.userId}:${childId}`,
                parentId: parent.userId,
                parentName: memberName(parent.userId),
                childId,
                childName: memberName(childId),
                chapterId: child?.chapterId ?? null,
                source: 'fixture',
                createdAt: parent.joinedAt,
                endedAt: null,
              },
              minor: isMinor(child?.memberType, child?.private.birthDate),
              haystack: [memberName(parent.userId), memberName(childId)],
              chapterId: child?.chapterId ?? null,
              status: 'active',
            };
          }),
        );
    case 'events':
      return db
        .list('events')
        .map((e) => ({
          row: {
            id: e.id,
            titleBg: e.translations.bg?.title ?? null,
            titleEn: e.translations.en?.title ?? null,
            kind: e.kind,
            category: e.category,
            scope: e.scope,
            status: e.status,
            chapterId: e.chapterId,
            startsAt: e.startsAt,
            endsAt: e.endsAt,
            locationBg: e.location.name?.bg ?? null,
            capacity: e.capacity,
            organizerName: memberName(e.organizerId),
            publishedAt: e.publishedAt,
            cancelledAt: e.cancelledAt,
            createdAt: e.createdAt,
          },
          minor: false,
          haystack: [
            e.translations.bg?.title,
            e.translations.en?.title,
            e.location.name?.bg,
            e.location.name?.en,
          ],
          chapterId: e.chapterId,
          status: e.status,
        }))
        .sort((a, b) => desc(a.row.startsAt, b.row.startsAt));
    case 'posts':
      return db
        .list('announcements')
        .map((p) => ({
          row: {
            id: p.id,
            titleBg: p.translations.bg?.title ?? null,
            titleEn: p.translations.en?.title ?? null,
            status: p.status,
            audienceScope: p.audience.scope,
            chapterId: p.chapterId,
            authorName: memberName(p.authorId),
            important: p.important ?? false,
            pinned: p.pinned,
            publishedAt: p.publishedAt,
            createdAt: p.createdAt,
          },
          minor: false,
          haystack: [p.translations.bg?.title, p.translations.en?.title],
          chapterId: p.chapterId,
          status: p.status,
        }))
        .sort((a, b) => desc(a.row.createdAt, b.row.createdAt));
    case 'duesCharges':
      return (db.get('duesLedger', 'ledger')?.state.charges ?? [])
        .map((c) => {
          const s = duesSubject(c.subjectId);
          return {
            row: {
              id: c.id,
              subjectName: s.name,
              demId: s.demId,
              chapterId: s.chapterId,
              cadence: c.cadence,
              periodStart: c.periodStart,
              periodEnd: c.periodEnd,
              dueDate: c.dueDate,
              amountCents: c.amountCents,
              state: c.state,
              voidReason: c.voidReason,
              createdAt: `${c.periodStart}T00:00:00.000Z`,
            },
            minor: s.minor,
            haystack: [s.name, s.demId],
            chapterId: s.chapterId,
            status: c.state,
          };
        })
        .sort((a, b) => desc(a.row.dueDate, b.row.dueDate));
    case 'duesPayments':
      return (db.get('duesLedger', 'ledger')?.state.payments ?? [])
        .map((p) => {
          const s = duesSubject(p.subjectId);
          return {
            row: {
              id: p.id,
              subjectName: s.name,
              demId: s.demId,
              chapterId: s.chapterId,
              ledger: p.ledger,
              method: p.method,
              amountCents: p.amountCents,
              receivedOn: p.receivedOn,
              reference: p.reference,
              state: p.state,
              voidReason: p.voidReason,
              recordedByName: memberName(p.recordedBy),
              createdAt: p.createdAt,
            },
            minor: s.minor,
            haystack: [s.name, s.demId, p.reference],
            chapterId: s.chapterId,
            status: p.state,
          };
        })
        .sort(
          (a, b) =>
            desc(a.row.receivedOn, b.row.receivedOn) || desc(a.row.createdAt, b.row.createdAt),
        );
    case 'donations':
      return db
        .list('donationPayments')
        .map((d) => {
          const named = db.get('donationPreferences', d.userId)?.showName ?? false;
          const member = db.get('members', d.userId);
          return {
            row: {
              id: d.id,
              donorName: named ? memberName(d.userId) : null,
              named,
              kind: d.kind,
              method: d.method,
              amountCents: d.amountCents,
              currency: 'EUR',
              receivedOn: d.receivedOn,
              createdAt: d.createdAt,
            },
            minor: isMinor(member?.memberType, member?.private.birthDate),
            haystack: named ? [memberName(d.userId)] : [],
            chapterId: null,
            status: d.kind,
          };
        })
        .sort(
          (a, b) =>
            desc(a.row.receivedOn, b.row.receivedOn) || desc(a.row.createdAt, b.row.createdAt),
        );
    case 'invitations':
      return db
        .list('invitations')
        .map((i) => {
          const person = i.personId ? db.get('personRecords', i.personId) : undefined;
          return {
            row: {
              id: i.id,
              kind: i.kind ?? 'staff',
              email: i.email,
              firstName: i.firstName,
              lastName: i.lastName,
              demId: i.demId,
              memberType: i.memberType,
              chapterId: i.chapterId,
              status: i.status,
              inviterName: memberName(i.invitedBy),
              preApproved: i.preApproved,
              createdAt: i.createdAt,
              expiresAt: i.expiresAt,
              acceptedAt: i.acceptedAt,
              revokedAt: i.revokedAt,
            },
            minor:
              i.kind === 'minor_claim' ||
              isMinor(person?.memberType ?? i.memberType, person?.birthDate ?? null),
            haystack: [i.email, i.firstName, i.lastName, i.demId],
            chapterId: i.chapterId,
            status: i.status,
          };
        })
        .sort((a, b) => desc(a.row.createdAt, b.row.createdAt));
    case 'claims':
      return db
        .list('personRecords')
        .filter((p) => p.claimSentAt !== null || p.claimedAt !== null)
        .map((p) => ({
          row: {
            id: p.id,
            demId: p.demId,
            name: personName(p),
            chapterId: p.chapterId,
            claimStep: p.claimStep,
            claimDelivery: p.claimSentAt ? 'sent' : null,
            claimSendCount: p.claimSendCount,
            claimSentAt: p.claimSentAt,
            claimDeliveredAt: null,
            claimConfirmedAt: null,
            claimedAt: p.claimedAt,
            claimedUserId: p.claimedUserId,
          },
          minor: isMinor(p.memberType, p.birthDate),
          haystack: [p.demId, p.firstNameBg, p.lastNameBg, p.firstNameEn, p.lastNameEn],
          chapterId: p.chapterId,
          status: p.claimStep,
        }))
        .sort((a, b) => desc(a.row.claimSentAt, b.row.claimSentAt));
  }
}

/** The filter keys used (never the values), as SQL's internal.data_browse_query returns them. */
function filterKeys(query: DataBrowseQuery): string[] {
  return [
    query.chapterId ? 'chapterId' : null,
    query.search?.trim() ? 'search' : null,
    query.status ? 'status' : null,
  ].filter((k): k is string => k !== null);
}

function select(table: DataTable, query: DataBrowseQuery): Built[] {
  if (!(DATA_TABLES as readonly string[]).includes(table)) {
    throw new ValidationError({ table: 'validation.invalid' }, 'dbCore.errors.invalidInput');
  }
  const search = query.search?.trim() ?? '';
  if (search.length > DATA_SEARCH_MAX) {
    throw new ValidationError({ search: 'validation.invalid' }, 'dbCore.errors.invalidInput');
  }
  if (query.status && !/^[a-z_]{1,40}$/.test(query.status)) {
    throw new ValidationError({ status: 'validation.invalid' }, 'dbCore.errors.invalidInput');
  }
  const needle = search.toLocaleLowerCase();
  return build(table).filter(
    (b) =>
      (!query.chapterId || b.chapterId === query.chapterId) &&
      (!query.status || b.status === query.status) &&
      (!needle || b.haystack.some((t) => t?.toLocaleLowerCase().includes(needle))),
  );
}

export function createMockDataBrowserRepository(): DataBrowserRepository {
  return {
    browse: (table, query, page) =>
      mockCall(() => {
        const subject = requireSubject();
        gate(subject);
        const all = select(table, query);
        const current = Math.max(1, Math.trunc(page) || 1);
        const rows = all
          .slice((current - 1) * DATA_BROWSE_PAGE_SIZE, current * DATA_BROWSE_PAGE_SIZE)
          .map((b) => b.row);
        appendAudit(subject, {
          action: 'data.browsed',
          entityType: 'data_table',
          entityId: table,
          chapterId: null,
          summary: { kind: 'key', key: 'dataBrowserDb.audit.browsed', params: { table } },
          metadata: {
            table,
            filterKeys: filterKeys(query),
            page: current,
            rows: rows.length,
            total: all.length,
          },
        });
        return {
          table,
          page: current,
          pageSize: DATA_BROWSE_PAGE_SIZE,
          total: all.length,
          minorRows: all.filter((b) => b.minor).length,
          rows,
        };
      }),

    exportRows: (table, query, options) =>
      mockCall(() => {
        const subject = requireSubject();
        gate(subject);
        const all = select(table, query);
        const kept = all.slice(0, DATA_EXPORT_CAP);
        const minorRows = kept.filter((b) => b.minor).length;
        if (minorRows > 0 && !options.confirmMinors) {
          throw new ConflictError('dataBrowserDb.errors.minorsConfirm');
        }
        appendAudit(subject, {
          action: 'data.exported',
          entityType: 'data_table',
          entityId: table,
          chapterId: null,
          summary: { kind: 'key', key: 'dataBrowserDb.audit.exported', params: { table } },
          metadata: {
            table,
            filterKeys: filterKeys(query),
            rows: kept.length,
            total: all.length,
            minors: minorRows > 0,
          },
        });
        return {
          table,
          total: all.length,
          truncated: all.length > DATA_EXPORT_CAP,
          minorRows,
          rows: kept.map((b) => b.row),
        };
      }),
  };
}
