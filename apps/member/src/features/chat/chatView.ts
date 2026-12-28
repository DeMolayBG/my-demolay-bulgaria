import { z } from 'zod';

import {
  HIDE_REASONS,
  MUTE_REASONS,
  REPORT_REASONS,
  type ChatMessage,
  type ConversationSummary,
  type MemberType,
} from '@/domain';
import { DB_LIMITS } from '@/domain/limits';
import { optionalText } from '@/domain/schemas';

/**
 * URL state and pure helpers of the Messages screens (M2h.6).
 *   /messages?c=<conversationId>&new=1&view=people|groups
 * The open thread lives in the URL so that Back on a phone returns from the thread to the list.
 */
export type ChatListView = 'all' | 'people' | 'groups';

export interface ChatUrlState {
  conversation: string | null;
  newOpen: boolean;
  view: ChatListView;
}

export const MESSAGE_MAX = DB_LIMITS.MESSAGE_MAX_CHARS;
export const REPORT_NOTE_MAX = 500;

export function parseChatQuery(params: URLSearchParams): ChatUrlState {
  const c = params.get('c')?.trim();
  const view = params.get('view');
  return {
    conversation: c ? c : null,
    newOpen: params.get('new') === '1',
    view: view === 'people' || view === 'groups' ? view : 'all',
  };
}

export function serializeChatQuery(state: ChatUrlState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.conversation) params.set('c', state.conversation);
  if (state.newOpen) params.set('new', '1');
  if (state.view !== 'all') params.set('view', state.view);
  return params;
}

export function filterConversations(
  list: readonly ConversationSummary[],
  view: ChatListView,
): ConversationSummary[] {
  if (view === 'all') return [...list];
  return list.filter((c) => (view === 'people' ? c.kind === 'direct' : c.kind !== 'direct'));
}

export type TextSegment =
  { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+/gi;
const TRAILING = /[.,;:!?)\]}'"»“”]+$/;

/**
 * Splits plain text into text and link segments. Only http and https URLs become links; every
 * other scheme (javascript:, data:, mailto:) stays text, and nothing is ever parsed as HTML (the
 * segments are rendered as React text). Trailing punctuation is left outside the link.
 */
export function linkify(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index;
    let url = match[0];
    const trailing = TRAILING.exec(url)?.[0] ?? '';
    if (trailing) url = url.slice(0, url.length - trailing.length);
    if (!isHttpUrl(url)) continue;
    if (start > last) segments.push({ kind: 'text', text: text.slice(last, start) });
    segments.push({ kind: 'link', text: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return segments;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
  } catch {
    return false;
  }
}

/** The facts of one person that the rule table of `start_direct` looks at. */
export interface ChatParty {
  userId: string;
  memberType: MemberType;
  chapterId: string | null;
  active: boolean;
  officeHolder: boolean;
  /** For a parent: the chapters of the linked children. */
  childChapterIds?: readonly string[];
}

const CHAT_MEMBER_TYPES: readonly MemberType[] = ['active', 'senior', 'advisor'];

/**
 * The rule table of M2h.1 (R1 to R5), mirrored for display. SQL decides; the repository re-checks.
 * A block is not known here (it is never revealed), so the server may still refuse.
 */
export function canStartWith(caller: ChatParty, target: ChatParty): boolean {
  if (caller.userId === target.userId || !caller.active || !target.active) return false;
  if (caller.memberType === 'parent') {
    // R4: only an advisor of a linked child's chapter.
    return (
      target.memberType === 'advisor' &&
      target.chapterId !== null &&
      (caller.childChapterIds ?? []).includes(target.chapterId)
    );
  }
  if (!CHAT_MEMBER_TYPES.includes(caller.memberType)) return false;
  // R5: nobody but a parent starts a conversation with a parent.
  if (!CHAT_MEMBER_TYPES.includes(target.memberType)) return false;
  return (
    (caller.chapterId !== null && caller.chapterId === target.chapterId) || // R1
    target.memberType === 'advisor' || // R2
    target.officeHolder ||
    caller.memberType === 'advisor' || // R3
    caller.officeHolder
  );
}

/** Messages of a thread, oldest first, without duplicates (pages overlap while polling). */
export function mergeMessages(...pages: ReadonlyArray<readonly ChatMessage[]>): ChatMessage[] {
  const byId = new Map<number, ChatMessage>();
  for (const page of pages) for (const message of page) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** The local calendar day of an ISO time, for the day separators of a thread. */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// eslint-disable-next-line no-control-regex -- the SQL rejects the same control characters
const CONTROL = /[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** A body the server will accept: trimmed, 1 to 2000 characters, no control characters but tabs and line breaks. */
export function validBody(body: string): boolean {
  const trimmed = body.trim();
  return trimmed.length >= 1 && trimmed.length <= MESSAGE_MAX && !CONTROL.test(trimmed);
}

/** Form schemas of the report, hide and mute dialogs. */
export const reportFormSchema = z.object({
  reason: z.enum(REPORT_REASONS, { error: 'validation.selectOption' }),
  note: optionalText(REPORT_NOTE_MAX),
});
export type ReportFormValues = z.input<typeof reportFormSchema>;
export type ReportFormOutput = z.output<typeof reportFormSchema>;

export const hideFormSchema = z.object({
  reason: z.enum(HIDE_REASONS, { error: 'validation.selectOption' }),
});
export type HideFormValues = z.input<typeof hideFormSchema>;

export const muteFormSchema = z.object({
  hours: z.enum(['1', '24', '168', '720'], { error: 'validation.selectOption' }),
  reason: z.enum(MUTE_REASONS, { error: 'validation.selectOption' }),
});
export type MuteFormValues = z.input<typeof muteFormSchema>;
