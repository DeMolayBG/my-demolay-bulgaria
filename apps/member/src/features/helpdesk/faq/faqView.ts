import { z } from 'zod';

import { FAQ_ANSWER_MAX, FAQ_QUESTION_MAX, type FaqItem, type Locale } from '@/domain';
import { requiredText } from '@/domain/schemas';

/**
 * The help center on /helpdesk (M2h.9): `?q=` filters the questions, `?view=faq-admin` opens the
 * editor for help.manage holders. Both sit beside the ticket drawer's `?ticket=`.
 */
export interface FaqUrlState {
  q: string;
  admin: boolean;
}

export function parseFaqQuery(params: URLSearchParams): FaqUrlState {
  return { q: (params.get('q') ?? '').slice(0, 100), admin: params.get('view') === 'faq-admin' };
}

/** Writes the FAQ keys into `params` (a copy), keeping every other key. */
export function withFaqQuery(params: URLSearchParams, state: FaqUrlState): URLSearchParams {
  const next = new URLSearchParams(params);
  if (state.q.trim()) next.set('q', state.q);
  else next.delete('q');
  if (state.admin) next.set('view', 'faq-admin');
  else next.delete('view');
  return next;
}

const fold = (value: string): string =>
  value.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/** Questions whose question or answer, in the page language, holds every word of the query. */
export function filterFaq(items: readonly FaqItem[], query: string, lang: Locale): FaqItem[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter((item) => {
    const haystack = fold(`${item.question[lang]} ${item.answer[lang]}`);
    return words.every((word) => haystack.includes(word));
  });
}

/** The ids with the item at `index` moved one step up (-1) or down (+1). */
export function moveId(ids: readonly string[], index: number, delta: -1 | 1): string[] {
  const target = index + delta;
  if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) return [...ids];
  const next = [...ids];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export type AnswerSegment = { kind: 'text'; text: string } | { kind: 'email'; text: string };

/** Splits an answer so the support address can be shown as a mailto link. */
export function answerSegments(answer: string, email: string): AnswerSegment[] {
  if (!email || !answer.includes(email)) return [{ kind: 'text', text: answer }];
  const parts = answer.split(email);
  return parts
    .flatMap<AnswerSegment>((text, index) =>
      index < parts.length - 1
        ? [
            { kind: 'text', text },
            { kind: 'email', text: email },
          ]
        : [{ kind: 'text', text }],
    )
    .filter((segment) => segment.text !== '');
}

export const faqEditSchema = z.object({
  questionBg: requiredText(FAQ_QUESTION_MAX, 3),
  questionEn: requiredText(FAQ_QUESTION_MAX, 3),
  answerBg: requiredText(FAQ_ANSWER_MAX, 3),
  answerEn: requiredText(FAQ_ANSWER_MAX, 3),
  published: z.boolean(),
});
export type FaqEditValues = z.input<typeof faqEditSchema>;
export type FaqEditOutput = z.output<typeof faqEditSchema>;

export const supportEmailSchema = z.object({
  email: z.union([z.literal(''), z.email({ error: 'validation.invalidEmail' }).max(254)]),
});
export type SupportEmailValues = z.input<typeof supportEmailSchema>;
