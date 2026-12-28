import { can } from '@/auth/policy';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/data/errors';
import type { ApplicationRepository } from '@/data/repositories';
import {
  appendAudit,
  db,
  mockCall,
  requireSubject,
  type ApplicationRecord,
  type PersonRecordRow,
} from '@/data/store';
import {
  APPLICATION_EDITABLE_FIELDS,
  APPLICATION_OPEN_STATUSES,
  APPLY_LIMITS,
  type ApplicationDetail,
  type ApplicationEditableField,
  type ApplicationSubmitInput,
  type ApplicationSummary,
  type AuditAction,
  type ID,
  type ISODate,
  type Subject,
} from '@/domain';
import {
  addDaysIso,
  addMonthsIso,
  applicationAge,
  candidateNameForms,
  normalizeCandidateName,
} from '@/domain/rules/applications';
import { toSofiaDateKey } from '@/i18n/format';
import { clock } from '@/lib/clock';
import { createId } from '@/lib/ids';
import { paths } from '@/lib/routes';

import { msg } from '../helpers';
import { notifyUsers } from '../services/notify';
import { subjectForUser } from '../services/subjects';

/**
 * Mock `ApplicationRepository` (M2h.10): the twin of the band-97 application functions
 * (20260101970330 to 970360), with the same error keys. The mock has no edge function: the form
 * token is a plain start time and the fill-time check is left to the server (the honeypot is kept).
 */

const RETENTION_MONTHS = 12;
const MIN_AGE = 12;
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9 ()-]{6,40}$/;

const today = (): ISODate => toSofiaDateKey(clock.now());
const text = (value: string | undefined | null): string | null => {
  const out = (value ?? '').trim();
  return out === '' ? null : out;
};

function newReference(): string {
  for (;;) {
    let out = '';
    for (let i = 0; i < 8; i += 1) {
      out += REFERENCE_ALPHABET[Math.floor(Math.random() * REFERENCE_ALPHABET.length)];
    }
    if (!db.find('applications', (a) => a.reference === out).length) return out;
  }
}

/** `internal.apply_may_review`. */
const mayReview = (subject: Subject, chapterId: ID) =>
  can(subject, 'application.review', { chapterId });
/** `internal.apply_may_read_restricted`. */
const mayReadRestricted = (subject: Subject, chapterId: ID) =>
  can(subject, 'person.restricted.read', { chapterId });

/** `internal.apply_caller`. */
function caller(): Subject {
  const subject = requireSubject();
  if (!can(subject, 'application.review') && !can(subject, 'person.restricted.read')) {
    throw new ForbiddenError(
      'missing_permission',
      'application.review',
      'applyDb.errors.forbidden',
    );
  }
  return subject;
}

/** `internal.apply_load`. */
function load(subject: Subject, id: ID, act: boolean): ApplicationRecord {
  const a = db.get('applications', id);
  if (!a) throw new NotFoundError('application', id);
  if (act) {
    if (!mayReview(subject, a.chapterId)) {
      throw new ForbiddenError(
        can(subject, 'application.review') ? 'scope_not_covered' : 'missing_permission',
        'application.review',
        'applyDb.errors.forbidden',
      );
    }
  } else if (!mayReview(subject, a.chapterId) && !mayReadRestricted(subject, a.chapterId)) {
    throw new ForbiddenError('scope_not_covered', 'application.review', 'applyDb.errors.forbidden');
  }
  return a;
}

function summaryJson(a: ApplicationRecord): ApplicationSummary {
  const chapter = db.get('chapters', a.chapterId);
  return {
    id: a.id,
    reference: a.reference,
    chapterId: a.chapterId,
    chapterName: chapter?.name ?? { en: '', bg: '' },
    status: a.status,
    submittedBy: a.submittedBy,
    firstNameEn: a.firstNameEn,
    lastNameEn: a.lastNameEn,
    firstNameBg: a.firstNameBg,
    lastNameBg: a.lastNameBg,
    age: a.birthDate ? applicationAge(a.birthDate, today()) : null,
    submittedAt: a.createdAt,
    firstReadingOn: a.firstReadingOn,
    secondReadingOn: a.secondReadingOn,
    interviewOn: a.interviewOn,
    ballotResult: a.ballotResult,
    initiatedOn: a.initiatedOn,
    scrubbed: a.firstNameEn === null,
  };
}

function detailJson(
  a: ApplicationRecord,
  subject: Subject,
  restricted: boolean,
): ApplicationDetail {
  const minutes = a.ballotMinutesId ? db.get('minutes', a.ballotMinutesId) : undefined;
  const parents = [
    [a.parent1Name, a.parent1Relation, a.parent1Email, a.parent1Phone],
    [a.parent2Name, a.parent2Relation, a.parent2Email, a.parent2Phone],
  ]
    .filter(([name]) => name !== null)
    .map(([name, relation, email, phone]) => ({
      name: name as string,
      relation: relation ?? null,
      email: email ?? null,
      phone: phone ?? null,
    }));
  const r = a.restricted;
  return {
    ...summaryJson(a),
    middleNameEn: a.middleNameEn,
    birthDate: a.birthDate,
    email: a.email,
    phone: a.phone,
    addressLine: a.addressLine,
    city: a.city,
    postalCode: a.postalCode,
    schoolName: a.schoolName,
    schoolGrade: a.schoolGrade,
    interests: a.interests,
    howHeard: a.howHeard,
    parents,
    parentConsent: a.parentConsent,
    ballotMinutes: minutes
      ? {
          id: minutes.id,
          number: minutes.number,
          year: minutes.year,
          meetingDate: minutes.meetingDate,
        }
      : null,
    decidedAt: a.decidedAt,
    personId: a.personId,
    updatedAt: a.updatedAt,
    canAct: mayReview(subject, a.chapterId),
    // the Chapter Chairman (a reviewer of the chapter) reads the full part too (owner 2026-12-28, 20260101980700)
    canReadRestricted: mayReadRestricted(subject, a.chapterId) || mayReview(subject, a.chapterId),
    restricted:
      restricted && r
        ? {
            beliefGiven: r.beliefAnswer.length > 0,
            sponsorNames: [...r.sponsorNames],
            sponsorLodge: r.sponsorLodge,
            sponsorLodgeTown: r.sponsorLodgeTown,
            parentStatuses: [r.parent1Status, r.parent2Status],
            relativesCount: r.masonicRelatives.length,
          }
        : null,
  };
}

function audit(
  subject: Subject | null,
  action: AuditAction,
  a: ApplicationRecord,
  key: string,
  metadata: Record<string, unknown> = {},
) {
  appendAudit(subject, {
    action,
    entityType: 'application',
    entityId: a.id,
    chapterId: a.chapterId,
    summary: msg(key),
    metadata: { applicationId: a.id, ...metadata },
    ...(subject === null && { actorId: null }),
  });
}

function save(a: ApplicationRecord, patch: Partial<ApplicationRecord>): ApplicationRecord {
  const next = { ...a, ...patch, updatedAt: clock.nowIso() };
  db.upsert('applications', next);
  return next;
}

/** `internal.apply_scrub`. */
const SCRUBBED: Partial<ApplicationRecord> = {
  firstNameEn: null,
  middleNameEn: null,
  lastNameEn: null,
  firstNameBg: null,
  lastNameBg: null,
  birthDate: null,
  email: null,
  phone: null,
  addressLine: null,
  city: null,
  postalCode: null,
  schoolName: null,
  schoolGrade: null,
  interests: null,
  howHeard: null,
  parent1Name: null,
  parent1Relation: null,
  parent1Email: null,
  parent1Phone: null,
  parent2Name: null,
  parent2Relation: null,
  parent2Email: null,
  parent2Phone: null,
  restricted: null,
};

/** The holders of a permission anywhere (`internal.audience_with_permission`, at a chapter or none). */
function holdersOf(permission: 'application.review' | 'system.manage', chapterId: ID | null) {
  return db
    .list('members')
    .map((m) => m.userId)
    .filter((userId) => {
      const s = subjectForUser(userId);
      return !!s && can(s, permission, chapterId ? { chapterId } : undefined);
    });
}

/** `service_application_submit`'s field rules (rate limits aside). */
function validate(input: ApplicationSubmitInput): {
  errors: Record<string, string>;
  age: number | null;
} {
  const errors: Record<string, string> = {};
  const set = (field: string, key: string) => {
    errors[field] = `applyDb.errors.${key}`;
  };
  const chapter = db.get('chapters', input.chapterId);
  if (!chapter || (chapter.kind ?? 'chapter') !== 'chapter' || chapter.status !== 'active') {
    set('chapterId', 'chapterInvalid');
  }
  if (input.submittedBy !== 'applicant' && input.submittedBy !== 'parent') {
    set('submittedBy', 'invalidInput');
  }
  const first = text(input.firstNameEn);
  const last = text(input.lastNameEn);
  if (!first || first.length > APPLY_LIMITS.NAME_MAX) set('firstNameEn', 'nameRequired');
  if (!last || last.length > APPLY_LIMITS.NAME_MAX) set('lastNameEn', 'nameRequired');
  for (const field of ['middleNameEn', 'firstNameBg', 'lastNameBg'] as const) {
    if ((text(input[field]) ?? '').length > APPLY_LIMITS.NAME_MAX) set(field, 'tooLong');
  }
  let age: number | null = null;
  const birth = text(input.birthDate);
  if (!birth || !/^\d{4}-\d{2}-\d{2}$/.test(birth)) {
    set('birthDate', 'birthDateRequired');
  } else {
    age = applicationAge(birth, today());
    if (birth > today() || age < MIN_AGE || age >= APPLY_LIMITS.MAX_AGE_EXCLUSIVE) {
      set('birthDate', 'age');
      age = null;
    }
  }
  const email = text(input.email);
  const phone = text(input.phone);
  if (!email && !phone) set('email', 'contactRequired');
  if (email && (email.length > 254 || !EMAIL.test(email))) set('email', 'emailInvalid');
  if (phone && !PHONE.test(phone)) set('phone', 'phoneInvalid');
  if (
    (text(input.addressLine) ?? '').length > 300 ||
    (text(input.city) ?? '').length > 120 ||
    (text(input.postalCode) ?? '').length > 20
  ) {
    set('addressLine', 'tooLong');
  }
  if ((text(input.schoolName) ?? '').length > 200) set('schoolName', 'tooLong');
  if ((text(input.schoolGrade) ?? '').length > 40) set('schoolGrade', 'tooLong');
  if ((text(input.interests) ?? '').length > APPLY_LIMITS.INTERESTS_MAX)
    set('interests', 'tooLong');
  if ((text(input.howHeard) ?? '').length > 200) set('howHeard', 'tooLong');
  if (input.parents.length > 2) set('parents', 'invalidInput');
  if (age !== null && age < 18) {
    if (!input.parents.some((p) => text(p.name) && text(p.email) && text(p.phone))) {
      set('parents', 'parentRequired');
    }
    if (!input.parentConsent) set('parentConsent', 'consentRequired');
  }
  if (!input.privacyAccepted) set('privacyAccepted', 'privacyRequired');
  const belief = text(input.beliefAnswer);
  if (!belief) set('beliefAnswer', 'beliefRequired');
  else if (belief.length > APPLY_LIMITS.BELIEF_MAX) set('beliefAnswer', 'tooLong');
  const sponsors = input.sponsorNames;
  if (sponsors.length < 1 || sponsors.length > APPLY_LIMITS.SPONSORS_MAX || !text(sponsors[0])) {
    set('sponsorNames', 'sponsorRequired');
  } else if (sponsors.some((s) => s.trim().length > APPLY_LIMITS.SPONSOR_NAME_MAX)) {
    set('sponsorNames', 'tooLong');
  }
  if (input.masonicRelatives.length > APPLY_LIMITS.RELATIVES_MAX) {
    set('masonicRelatives', 'invalidInput');
  }
  return { errors, age };
}

function submit(input: ApplicationSubmitInput): { reference: string } {
  const { errors } = validate(input);
  if (Object.keys(errors).length) {
    throw new ValidationError(errors, 'applyDb.errors.invalidInput');
  }
  const email = text(input.email)?.toLowerCase() ?? null;
  const birthDate = input.birthDate;
  // a resubmit of an open application answers its reference and changes nothing
  const open = db.find(
    'applications',
    (a) =>
      email !== null &&
      a.email === email &&
      a.birthDate === birthDate &&
      APPLICATION_OPEN_STATUSES.includes(a.status),
  )[0];
  if (open) return { reference: open.reference };
  const openInChapter = db.count(
    'applications',
    (a) => a.chapterId === input.chapterId && APPLICATION_OPEN_STATUSES.includes(a.status),
  );
  if (openInChapter >= APPLY_LIMITS.OPEN_PER_CHAPTER) {
    throw new ConflictError('applyDb.errors.chapterFull');
  }
  const [p1, p2] = input.parents;
  const at = clock.nowIso();
  const a: ApplicationRecord = {
    id: createId('app'),
    reference: newReference(),
    chapterId: input.chapterId,
    status: 'submitted',
    submittedBy: input.submittedBy,
    firstNameEn: text(input.firstNameEn),
    middleNameEn: text(input.middleNameEn),
    lastNameEn: text(input.lastNameEn),
    firstNameBg: text(input.firstNameBg),
    lastNameBg: text(input.lastNameBg),
    birthDate,
    email,
    phone: text(input.phone),
    addressLine: text(input.addressLine),
    city: text(input.city),
    postalCode: text(input.postalCode),
    schoolName: text(input.schoolName),
    schoolGrade: text(input.schoolGrade),
    interests: text(input.interests),
    howHeard: text(input.howHeard),
    parent1Name: text(p1?.name),
    parent1Relation: text(p1?.relation),
    parent1Email: text(p1?.email)?.toLowerCase() ?? null,
    parent1Phone: text(p1?.phone),
    parent2Name: text(p2?.name),
    parent2Relation: text(p2?.relation),
    parent2Email: text(p2?.email)?.toLowerCase() ?? null,
    parent2Phone: text(p2?.phone),
    parentConsent: input.parentConsent,
    firstReadingOn: null,
    secondReadingOn: null,
    interviewOn: null,
    ballotMinutesId: null,
    ballotResult: null,
    decidedBy: null,
    decidedAt: null,
    initiatedOn: null,
    personId: null,
    purgeAfter: null,
    restricted: {
      beliefAnswer: text(input.beliefAnswer) as string,
      sponsorNames: input.sponsorNames.map((s) => s.trim()).filter(Boolean),
      sponsorLodge: text(input.sponsorLodge),
      sponsorLodgeTown: text(input.sponsorLodgeTown),
      parent1Status: input.parent1Status ?? null,
      parent2Status: input.parent2Status ?? null,
      masonicRelatives: input.masonicRelatives,
    },
    createdAt: at,
    updatedAt: at,
  };
  db.transaction(() => {
    db.upsert('applications', a);
    notifyUsers(holdersOf('application.review', a.chapterId), {
      category: 'approvals',
      title: msg('applyDb.notifications.applicationReceived.title'),
      body: msg('applyDb.notifications.applicationReceived.body'),
      link: { to: paths.applicationDetail(a.id), entityType: 'application', entityId: a.id },
      actorId: null,
    });
    audit(null, 'application.submitted', a, 'messages.audit.applicationSubmitted', {
      chapterId: a.chapterId,
    });
  });
  return { reference: a.reference };
}

const FIELD_LIMIT = (field: ApplicationEditableField): number =>
  ['addressLine', 'parent1Name', 'parent2Name', 'schoolName', 'howHeard'].includes(field)
    ? 200
    : field === 'interests'
      ? 500
      : ['email', 'parent1Email', 'parent2Email'].includes(field)
        ? 254
        : field === 'postalCode'
          ? 20
          : 80;

export function createMockApplicationRepository(): ApplicationRepository {
  return {
    chapters: () =>
      mockCall(() =>
        db
          .find('chapters', (c) => (c.kind ?? 'chapter') === 'chapter' && c.status === 'active')
          .map((c) => ({ id: c.id, slug: c.slug, name: c.name }))
          .sort((a, b) => a.name.en.localeCompare(b.name.en)),
      ),

    formToken: () => mockCall(() => `mock.${clock.now().getTime()}`),

    submit: (input, guard) =>
      mockCall(() => {
        if (guard.website.trim() !== '' || !/^mock\.\d+$/.test(guard.token)) {
          throw new ValidationError({}, 'applyDb.errors.formExpired');
        }
        return submit(input);
      }),

    list: (filter = {}) =>
      mockCall(() => {
        const subject = caller();
        return db
          .find(
            'applications',
            (a) =>
              (!filter.chapterId || a.chapterId === filter.chapterId) &&
              (!filter.status || a.status === filter.status) &&
              (mayReview(subject, a.chapterId) || mayReadRestricted(subject, a.chapterId)),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
          .slice(0, 100)
          .map(summaryJson);
      }),

    get: (id) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, false);
        if (a.restricted) {
          audit(
            subject,
            'application.restricted_viewed',
            a,
            'messages.audit.applicationRestrictedViewed',
            {
              full: false,
            },
          );
        }
        return detailJson(a, subject, a.restricted !== null);
      }),

    restrictedGet: (id) =>
      mockCall(() => {
        const subject = requireSubject();
        if (!can(subject, 'person.restricted.read') && !can(subject, 'application.review')) {
          throw new ForbiddenError(
            'missing_permission',
            'person.restricted.read',
            'applyDb.errors.forbidden',
          );
        }
        const a = db.get('applications', id);
        if (!a) throw new NotFoundError('application', id);
        if (!mayReadRestricted(subject, a.chapterId) && !mayReview(subject, a.chapterId)) {
          throw new ForbiddenError(
            'scope_not_covered',
            'person.restricted.read',
            'applyDb.errors.forbidden',
          );
        }
        if (!a.restricted) throw new NotFoundError('application', id);
        audit(
          subject,
          'application.restricted_viewed',
          a,
          'messages.audit.applicationRestrictedViewed',
          {
            full: true,
          },
        );
        return structuredClone(a.restricted);
      }),

    update: (id, patch) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        const keys = Object.keys(patch).sort();
        if (!keys.length) throw new ValidationError({}, 'applyDb.errors.invalidInput');
        const notEditable = keys.filter(
          (k) => !(APPLICATION_EDITABLE_FIELDS as readonly string[]).includes(k),
        );
        if (notEditable.length) {
          throw new ValidationError(
            Object.fromEntries(notEditable.map((k) => [k, 'applyDb.errors.notEditable'])),
            'applyDb.errors.notEditable',
          );
        }
        if (a.status !== 'submitted' && a.status !== 'in_review') {
          throw new ConflictError('applyDb.errors.wrongStatus');
        }
        const errors: Record<string, string> = {};
        const next: Partial<ApplicationRecord> = {};
        for (const key of keys as ApplicationEditableField[]) {
          let value = text(patch[key]);
          if ((key === 'firstNameEn' || key === 'lastNameEn') && value === null) {
            errors[key] = 'applyDb.errors.nameRequired';
          } else if ((value ?? '').length > FIELD_LIMIT(key)) {
            errors[key] = 'applyDb.errors.tooLong';
          } else if (key.endsWith('mail') && value !== null && !EMAIL.test(value)) {
            errors[key] = 'applyDb.errors.emailInvalid';
          }
          if (key.endsWith('mail') && value) value = value.toLowerCase();
          next[key] = value;
        }
        if (Object.keys(errors).length) {
          throw new ValidationError(errors, 'applyDb.errors.invalidInput');
        }
        const saved = save(a, next);
        audit(subject, 'application.updated', saved, 'messages.audit.applicationUpdated', {
          fields: keys,
        });
        return detailJson(saved, subject, false);
      }),

    startReview: (id) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        if (a.status !== 'submitted') throw new ConflictError('applyDb.errors.wrongStatus');
        const saved = save(a, { status: 'in_review' });
        audit(
          subject,
          'application.review_started',
          saved,
          'messages.audit.applicationReviewStarted',
        );
        return detailJson(saved, subject, false);
      }),

    recordStep: (id, step, on) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        if (!on)
          throw new ValidationError(
            { on: 'applyDb.errors.dateRequired' },
            'applyDb.errors.invalidInput',
          );
        if (a.status !== 'in_review') throw new ConflictError('applyDb.errors.wrongStatus');
        if (on > addDaysIso(today(), APPLY_LIMITS.STEP_DAYS_AHEAD)) {
          throw new ValidationError(
            { on: 'applyDb.errors.stepFuture' },
            'applyDb.errors.stepFuture',
          );
        }
        if (on < toSofiaDateKey(new Date(a.createdAt))) {
          throw new ValidationError(
            { on: 'applyDb.errors.stepBeforeSubmission' },
            'applyDb.errors.stepBeforeSubmission',
          );
        }
        if (
          (step === 'second_reading' && (!a.firstReadingOn || on < a.firstReadingOn)) ||
          (step === 'first_reading' && a.secondReadingOn !== null && on > a.secondReadingOn)
        ) {
          throw new ValidationError({ on: 'applyDb.errors.stepOrder' }, 'applyDb.errors.stepOrder');
        }
        const saved = save(a, {
          ...(step === 'first_reading' && { firstReadingOn: on }),
          ...(step === 'second_reading' && { secondReadingOn: on }),
          ...(step === 'interview' && { interviewOn: on }),
        });
        audit(
          subject,
          'application.step_recorded',
          saved,
          'messages.audit.applicationStepRecorded',
          {
            step,
            on,
          },
        );
        return detailJson(saved, subject, false);
      }),

    markReady: (id) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        if (a.status !== 'in_review') throw new ConflictError('applyDb.errors.wrongStatus');
        if (!a.firstReadingOn || !a.secondReadingOn || !a.interviewOn) {
          throw new ConflictError('applyDb.errors.stepsMissing');
        }
        const saved = save(a, { status: 'ready_for_ballot' });
        audit(subject, 'application.marked_ready', saved, 'messages.audit.applicationMarkedReady');
        return detailJson(saved, subject, false);
      }),

    recordBallot: (id, minutesId) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        if (!can(subject, 'minutes.ballot.read', { chapterId: a.chapterId })) {
          throw new ForbiddenError(
            'missing_permission',
            'minutes.ballot.read',
            'applyDb.errors.forbidden',
          );
        }
        if (a.status !== 'ready_for_ballot' && a.status !== 'deferred') {
          throw new ConflictError('applyDb.errors.wrongStatus');
        }
        const m = db.get('minutes', minutesId);
        if (!m || m.chapterId !== a.chapterId || m.status !== 'approved') {
          throw new ConflictError('applyDb.errors.minutesNotApproved');
        }
        const forms = candidateNameForms(a);
        const vote = m.ballot.find(
          (b) =>
            b.reading === 'vote' &&
            b.result !== null &&
            forms.includes(normalizeCandidateName(b.candidateName) ?? ''),
        );
        if (!vote?.result) throw new ConflictError('applyDb.errors.notInMinutes');
        const result = vote.result;
        const saved = save(a, {
          ballotMinutesId: m.id,
          ballotResult: result,
          status: result,
          decidedBy: subject.userId,
          decidedAt: clock.nowIso(),
          purgeAfter: result === 'rejected' ? addMonthsIso(today(), RETENTION_MONTHS) : null,
        });
        audit(
          subject,
          'application.ballot_recorded',
          saved,
          'messages.audit.applicationBallotRecorded',
          {
            minutesId: m.id,
            result,
          },
        );
        return detailJson(saved, subject, false);
      }),

    initiate: (id, on) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        if (a.status !== 'elected') throw new ConflictError('applyDb.errors.wrongStatus');
        const ballotOn = a.ballotMinutesId
          ? db.get('minutes', a.ballotMinutesId)?.meetingDate
          : null;
        if (!on || on > today() || (ballotOn && on < ballotOn)) {
          throw new ValidationError(
            { on: 'applyDb.errors.initiateDate' },
            'applyDb.errors.initiateDate',
          );
        }
        if (
          a.email &&
          db.find('personRecords', (p) => p.email === a.email && p.birthDate === a.birthDate).length
        ) {
          throw new ConflictError('applyDb.errors.duplicatePerson');
        }
        const r = a.restricted;
        const at = clock.nowIso();
        const personId = createId('pr');
        const person: PersonRecordRow = {
          id: personId,
          demId: null,
          importKey: `application-${a.id}`,
          firstNameEn: a.firstNameEn ?? '',
          middleNameEn: a.middleNameEn,
          lastNameEn: a.lastNameEn ?? '',
          firstNameBg: a.firstNameBg,
          middleNameBg: null,
          lastNameBg: a.lastNameBg,
          memberType: 'active',
          diStatus: null,
          advisorStatus: null,
          chapterId: a.chapterId,
          chapterCode: null,
          majorityOn: null,
          birthDate: a.birthDate,
          birthDateSelfDeclared: false,
          email: a.email,
          phone: a.phone,
          addressLine: a.addressLine,
          city: a.city,
          postalCode: a.postalCode,
          country: null,
          positions: [],
          rolloutWave: null,
          waveAssignedBy: null,
          claimedUserId: null,
          claimedAt: null,
          claimSentAt: null,
          claimSendCount: 0,
          source: 'application',
          ledgerMatched: false,
          corrections: null,
          claimStep: 'confirm',
          isFictional: true,
          createdAt: at,
          updatedAt: at,
        };
        let saved = a;
        db.transaction(() => {
          db.upsert('personRecords', person);
          db.upsert('personRestricted', {
            id: personId,
            personId,
            beliefAnswer: r?.beliefAnswer ?? null,
            isMason: r
              ? [r.parent1Status, r.parent2Status].some((s) => s === 'mason' || s === 'both') ||
                r.masonicRelatives.length > 0
              : null,
            sponsorNames: r?.sponsorNames ?? [],
            sponsorLodge: r?.sponsorLodge ?? null,
            sponsorLodgeTown: r?.sponsorLodgeTown ?? null,
            parent1Name: a.parent1Name,
            parent1Status: r?.parent1Status ?? null,
            parent2Name: a.parent2Name,
            parent2Status: r?.parent2Status ?? null,
            employerName: null,
            jobTitle: null,
            employerCity: null,
            spouseName: null,
            spouseJob: null,
            children: [],
            degreeDates: [],
            awards: [],
            advisoryCouncilHistory: [],
            diHistory: [],
            lccCourses: [],
            diSessions: [],
            socialNetworks: [],
            ledgerImport: null,
            extraColumns: {},
          });
          saved = save(a, {
            ...SCRUBBED,
            status: 'initiated',
            initiatedOn: on,
            personId,
            purgeAfter: addMonthsIso(on, RETENTION_MONTHS),
          });
          notifyUsers(holdersOf('system.manage', null), {
            category: 'approvals',
            title: msg('applyDb.notifications.initiated.title'),
            body: msg('applyDb.notifications.initiated.body'),
            link: { to: paths.people(), entityType: 'person', entityId: personId },
            actorId: subject.userId,
          });
          audit(subject, 'application.initiated', saved, 'messages.audit.applicationInitiated', {
            personId,
          });
        });
        return { application: detailJson(saved, subject, false), personId };
      }),

    withdraw: (id) =>
      mockCall(() => {
        const subject = caller();
        const a = load(subject, id, true);
        if (!APPLICATION_OPEN_STATUSES.includes(a.status)) {
          throw new ConflictError('applyDb.errors.wrongStatus');
        }
        const saved = save(a, {
          ...SCRUBBED,
          status: 'withdrawn',
          decidedBy: subject.userId,
          decidedAt: clock.nowIso(),
          purgeAfter: addMonthsIso(today(), RETENTION_MONTHS),
        });
        audit(subject, 'application.withdrawn', saved, 'messages.audit.applicationWithdrawn');
        return detailJson(saved, subject, false);
      }),
  };
}
