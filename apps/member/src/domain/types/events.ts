import type { ID, ISODateTime, Locale, LocalizedText, PersonRef, Translations } from './common';
import type { TranslationState } from './translations';

export const EVENT_STATUSES = ['draft', 'published', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_SCOPES = ['national', 'chapter'] as const;
export type EventScope = (typeof EVENT_SCOPES)[number];

export const EVENT_CATEGORIES = [
  'meeting',
  'ceremony',
  'service',
  'social',
  'education',
  'sports',
  'conference',
  'fundraiser',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/**
 * What kind of event it is (owner follow-ups 2026-12-28): a public ceremony is open and may welcome guests; a closed
 * work (a secret degree or ritual work) and a rehearsal are for members only, with no guests. Required in every form;
 * an event that never had one (older rows, imports) is a closed work.
 */
export const EVENT_KINDS = ['public_ceremony', 'closed_work', 'rehearsal'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
/** Closed works and rehearsals: members only, never guests. */
export function isClosedEventKind(kind: EventKind): boolean {
  return kind !== 'public_ceremony';
}

/** Who may see the participant list (totals are always visible to anyone who can see the event). */
export const PARTICIPANT_VISIBILITIES = ['members', 'organizers'] as const;
export type ParticipantVisibility = (typeof PARTICIPANT_VISIBILITIES)[number];

/** The seven DeMolay obligatory days; a chapter tags one of its events with a day. */
export const OBLIGATORY_DAY_IDS = [
  'frank_land',
  'comfort',
  'patriots',
  'devotional',
  'educational',
  'parents',
  'government',
] as const;
export type ObligatoryDayId = (typeof OBLIGATORY_DAY_IDS)[number];

/**
 * Guidance for one obligatory day (20260101985100, 20260101985110): the usual date window and a few
 * ideas. No day has a responsible office: any member may lead it (owner, 2026-12-29). Edited by the
 * EO, the national staff and system administrators (`obligatory_day.manage`); the shipped text is generic.
 */
export interface ObligatoryDayGuide {
  day: ObligatoryDayId;
  window: { bg: string; en: string };
  ideas: { bg: string[]; en: string[] };
  updatedAt: string;
}
export type ObligatoryDayGuideInput = Pick<ObligatoryDayGuide, 'window' | 'ideas'>;
/**
 * At most `ideas` ideas per language (approved proposals included), each up to `idea` characters;
 * a rejection reason up to `reason`; at most `pending` proposals of one person wait at once.
 */
export const OBLIGATORY_GUIDE_LIMITS = {
  ideas: 12,
  idea: 200,
  window: 160,
  reason: 300,
  pending: 5,
} as const;

export const OBLIGATORY_IDEA_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ObligatoryIdeaStatus = (typeof OBLIGATORY_IDEA_STATUSES)[number];
/**
 * An idea for an obligatory day proposed by any active person, parents included (20260101985110).
 * `proposer` is set only in an editor's queue; the proposer's own list carries null.
 */
export interface ObligatoryDayIdea {
  id: string;
  day: ObligatoryDayId;
  body: string;
  status: ObligatoryIdeaStatus;
  reason: string | null;
  proposer: PersonRef | null;
  createdAt: string;
  decidedAt: string | null;
}
/** An editor's decision: approve with both wordings (appended to the day's ideas) or reject. */
export type ObligatoryIdeaDecision =
  { kind: 'approve'; bg: string; en: string } | { kind: 'reject'; reason: string };

export const RSVP_STATUSES = ['going', 'maybe', 'not_going'] as const;
export type RsvpStatus = (typeof RSVP_STATUSES)[number];

export const ATTENDANCE_STATUSES = ['present', 'absent', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface EventTranslation {
  title: string;
  summary: string;
  /** Plain text with blank-line paragraphs. */
  description: string;
}

export interface EventLocation {
  name: LocalizedText;
  address: LocalizedText;
  online: boolean;
  /** Meeting link for online events (fictional in the prototype). */
  url: string | null;
}

/** Internal organizer note (visible only to users who can manage the event). */
export interface EventNote {
  id: ID;
  authorId: ID;
  body: string;
  createdAt: ISODateTime;
}

/** One photo of an event's gallery. `url` is a signed (or demo) address the browser can load. */
export interface EventPhoto {
  id: ID;
  url: string;
  position: number;
  caption: LocalizedText;
}

/** exact: the date and time are real. month: the day is assumed, so screens show month and year only. */
export type EventDatePrecision = 'exact' | 'month';

/**
 * An organizational event. Named `Event` per the spec; when a file also needs the DOM `Event`
 * type, import as `import type { Event as OrgEvent } from '@/domain'`.
 */
export interface Event {
  id: ID;
  status: EventStatus;
  scope: EventScope;
  /** Organizing chapter, or null for national events. */
  chapterId: ID | null;
  category: EventCategory;
  kind: EventKind;
  translations: Translations<EventTranslation>;
  translationStatus: Record<Locale, TranslationState>;
  startsAt: ISODateTime;
  endsAt: ISODateTime;
  location: EventLocation;
  organizerId: ID;
  /** null = unlimited. */
  capacity: number | null;
  /** null = RSVP open until the event starts. */
  registrationDeadline: ISODateTime | null;
  participantVisibility: ParticipantVisibility;
  /** The obligatory day this event marks, or null. */
  obligatoryDay: ObligatoryDayId | null;
  notes: EventNote[];
  cancelledReason: string | null;
  cancelledAt: ISODateTime | null;
  publishedAt: ISODateTime | null;
  imageUrl: string | null;
  /** 'month' for events of the old app whose day is assumed (screens show month and year and an approximate-date note). */
  datePrecision: EventDatePrecision;
  /** Photos in the gallery. A list item carries the cover only; the detail read carries all of them. */
  photos: EventPhoto[];
  /** How many photos the event has in all (`photos` may hold fewer in a list). */
  photoCount: number;
  createdBy: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  /** A placeholder from the calendar import: an officer still has to fill in the details (M2i). */
  needsDetails: boolean;
  /** Counts content changes; a placeholder save sends the value it saw (the first save wins). */
  revision: number;
  /** A member added this event to the own chapter's calendar, with no approval (M2i). */
  addedByMember: boolean;
  /** The most guests one member may bring, 0 to 10; 0 or absent = none (M2j). */
  guestsAllowed?: number;
}
export type OrgEvent = Event;

/** The most guests an organiser may allow per member (M2j). */
export const MAX_GUESTS_PER_MEMBER = 10;

export interface ParticipantTotals {
  going: number;
  maybe: number;
  notGoing: number;
  capacity: number | null;
  /** null when capacity is unlimited. */
  spotsLeft: number | null;
  isFull: boolean;
  /** Guests of the going replies; they take places too (M2j). */
  guests: number;
}

/** Event as returned to the UI. `notes` is [] unless the viewer can manage the event. */
export interface EventView extends Omit<Event, 'organizerId' | 'createdBy'> {
  /**
   * `null` for an event a member added, except for its creator and the managers (the database
   * hides the person: a creator can be a minor).
   */
  organizerId: ID | null;
  createdBy: ID | null;
  organizer: PersonRef | null;
  chapterName: LocalizedText | null;
  myRsvp: RsvpStatus | null;
  totals: ParticipantTotals;
  /** M2j: guests per member (0 = none), the viewer's own guests, and the organiser's counts. */
  guestsAllowed: number;
  myGuests: number;
  goingCount: number;
  guestCount: number;
  /** The event's poll, if it has one (M2j). */
  pollId: ID | null;
}

/** One RSVP (one per user per event). */
export interface RSVP {
  id: ID;
  eventId: ID;
  userId: ID;
  status: RsvpStatus;
  respondedAt: ISODateTime;
  /** Guests coming with a going reply (M2j); never named. Absent = 0. */
  guests?: number;
}
export type Rsvp = RSVP;

/** Participant list row (only returned when the viewer may see participants). */
export interface Participant {
  person: PersonRef;
  chapterId: ID;
  status: RsvpStatus;
  respondedAt: ISODateTime;
  /** M2j: a count only. */
  guests: number;
}

export interface AttendanceRecord {
  id: ID;
  eventId: ID;
  userId: ID;
  status: AttendanceStatus;
  recordedBy: ID;
  recordedAt: ISODateTime;
}

/** Attendance sheet row: every eligible member with their RSVP and recorded attendance. */
export interface AttendanceEntry {
  person: PersonRef;
  chapterId: ID;
  rsvp: RsvpStatus | null;
  record: AttendanceRecord | null;
  /** M2j: the guests of a going reply, a count only. */
  guests: number;
}

export interface AttendanceInput {
  userId: ID;
  status: AttendanceStatus;
}

export const EVENT_WHEN = ['upcoming', 'past', 'all'] as const;
export type EventWhen = (typeof EVENT_WHEN)[number];

export interface EventListQuery {
  when?: EventWhen;
  scope?: EventScope | 'all';
  /** Omit for all chapters. */
  chapterId?: ID;
  search?: string;
  category?: EventCategory | 'all';
  /** "YYYY-MM" (Europe/Sofia) — compact calendar view. */
  month?: string;
  /** Include draft/cancelled events the viewer may manage (management views). */
  includeUnpublished?: boolean;
  status?: EventStatus | 'all';
}

export interface EventInput {
  translations: Translations<EventTranslation>;
  scope: EventScope;
  chapterId: ID | null;
  category: EventCategory;
  kind: EventKind;
  startsAt: ISODateTime;
  endsAt: ISODateTime;
  location: EventLocation;
  capacity: number | null;
  registrationDeadline: ISODateTime | null;
  participantVisibility: ParticipantVisibility;
  /** Omit on update to keep the stored value. */
  obligatoryDay?: ObligatoryDayId | null;
}

/** Set through `setImage`, after the event exists (the M3 `set_event_image` shape). */
export interface EventImageInput {
  /** JPEG, PNG or WebP data URL prepared in the browser. */
  src: string;
}

/** Read model of the obligatory-day progress panel (no notes, location or participants). */
export interface ObligatoryDayEvent {
  eventId: ID;
  chapterId: ID | null;
  scope: EventScope;
  day: ObligatoryDayId;
  title: LocalizedText;
  startsAt: ISODateTime;
  endsAt: ISODateTime;
}

/** Create payload: `publish: true` publishes immediately when the subject may do so. */
export interface EventCreateInput extends EventInput {
  publish: boolean;
}

/** Mock "Add to calendar" export (.ics text; the UI turns it into a download). */
export interface CalendarExport {
  fileName: string;
  mimeType: 'text/calendar';
  content: string;
}

/** One placeholder event an officer is asked to complete (`my_event_prompts`). */
export interface EventPrompt {
  eventId: ID;
  chapterId: ID | null;
  scope: EventScope;
  startsAt: ISODateTime;
  titleBg: string | null;
  titleEn: string | null;
  revision: number;
}

/** The home card's data: the next placeholders and the true count. */
export interface EventPromptList {
  total: number;
  items: EventPrompt[];
}
