import type { ID, ISODateTime, LocalizedText } from './common';

/**
 * Engagement (M2j): important posts, read confirmations, polls and phone notifications. Guest counts
 * live on the event types. SQL (band 99) is the source of truth; the mock repeats its rules.
 */

/** Days after publication at which the one read-confirmation reminder goes out; null = none. */
export const ACK_REMINDER_DAYS = [1, 3, 7] as const;
export type AckReminderDays = (typeof ACK_REMINDER_DAYS)[number];

/** The two switches of the composer, set after the post is saved. */
export interface PostEngagementInput {
  important: boolean;
  ackRequired: boolean;
  ackReminderDays: AckReminderDays | null;
}

/** The weekly cap of important posts for one audience; `left` is null without post.publish on it. */
export interface ImportantCap {
  cap: number;
  left: number | null;
}

/** One person in the confirmation lists: display name and chapter, no contact data. */
export interface AckPerson {
  userId: ID;
  displayName: LocalizedText;
  chapterId: ID | null;
  chapterName: LocalizedText | null;
  ackedAt: ISODateTime | null;
}

/** Counts for every reader; the lists only for the author and the publishers of the audience. */
export interface PostAckStatus {
  postId: ID;
  audience: number;
  acked: number;
  named: boolean;
  ackedList: AckPerson[] | null;
  pendingList: AckPerson[] | null;
}

export interface PostAckExport {
  postId: ID;
  ackedList: AckPerson[];
  pendingList: AckPerson[];
}

/** A post that still waits for the reader's confirmation (the home card). */
export interface PendingAck {
  postId: ID;
  title: LocalizedText;
  important: boolean;
  publishedAt: ISODateTime;
}

export const POLL_KINDS = ['single', 'multiple'] as const;
export type PollKind = (typeof POLL_KINDS)[number];
export const POLL_RESULTS = ['named', 'anonymous'] as const;
export type PollResults = (typeof POLL_RESULTS)[number];
export const POLL_TARGETS = ['post', 'event'] as const;
export type PollTarget = (typeof POLL_TARGETS)[number];
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 10;
export const POLL_QUESTION_MAX = 300;
export const POLL_OPTION_MAX = 120;

export interface PollVoter {
  userId: ID;
  displayName: LocalizedText;
}

export interface PollOption {
  id: ID;
  position: number;
  label: LocalizedText;
  /** null until the viewer may see the counts. */
  count: number | null;
  /** Only for a named poll and only for those who may see names. */
  voters: PollVoter[] | null;
}

/** A poll as the viewer may see it. An anonymous poll never carries a voter. */
export interface Poll {
  id: ID;
  postId: ID | null;
  eventId: ID | null;
  question: LocalizedText;
  kind: PollKind;
  maxChoices: number | null;
  results: PollResults;
  closesAt: ISODateTime;
  closedEarlyAt: ISODateTime | null;
  closed: boolean;
  createdBy: ID;
  canManage: boolean;
  canVote: boolean;
  canSeeNames: boolean;
  hasVotes: boolean;
  myChoices: ID[];
  voterCount: number | null;
  options: PollOption[];
}

export interface PollInput {
  question: LocalizedText;
  kind: PollKind;
  maxChoices: number | null;
  results: PollResults;
  closesAt: ISODateTime;
  options: Array<{ label: LocalizedText }>;
}

/** The categories with a phone switch (chat has none, M2j). */
export const PUSH_SWITCH_CATEGORIES = [
  'announcements',
  'events',
  'resources',
  'chapter',
  'approvals',
  'account',
  'system',
] as const;
export type PushSwitchCategory = (typeof PUSH_SWITCH_CATEGORIES)[number];

/** What a linked parent turned off for a minor (M2j decision 7, 20260101990500). */
export interface MinorPushOff {
  allOff: boolean;
  categories: PushSwitchCategory[];
}

/**
 * This device and the number of devices of the viewer registered for phone notifications, and what
 * a parent turned off (null when nothing is, or the viewer is not a minor).
 */
export interface PushDeviceStatus {
  subscribed: boolean;
  devices: number;
  parentOff: MinorPushOff | null;
}

/** A parent's phone-notification switches for one linked minor (`parent_minor_push_list`). */
export interface MinorPushControl {
  childId: ID;
  displayName: LocalizedText;
  allOff: boolean;
  offCategories: PushSwitchCategory[];
  updatedAt: ISODateTime | null;
}

/** A browser push subscription (PushSubscription.toJSON()). */
export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
}
