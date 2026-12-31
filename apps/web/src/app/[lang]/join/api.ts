/** The browser's two calls of `enquiry-submit`. No cookie, no key, and nothing kept. */
import {
  enquirySubmitResponseSchema,
  enquiryTokenResponseSchema,
  functionErrorBodySchema,
  type EnquirySubmitRequest,
} from '@db/contracts/functions';
import type { z } from 'zod';

const TIMEOUT_MS = 20_000;

export type Failure =
  /** A robot check failed, which includes a form left open too long. */
  | { kind: 'refused' }
  /** Too many calls from this address. */
  | { kind: 'limited' }
  /** Too many enquiries are waiting. */
  | { kind: 'full' }
  /** The database refused a field, or the whole form when it names none. */
  | { kind: 'invalid'; field?: string }
  | { kind: 'unavailable' };

export type Answer<T> = { ok: true; data: T } | ({ ok: false } & Failure);

function failureOf(body: unknown): Failure {
  const parsed = functionErrorBodySchema.safeParse(body);
  if (!parsed.success) return { kind: 'unavailable' };
  const { status, key, field } = parsed.data.error;
  if (key.endsWith('.tooManyOpen')) return { kind: 'full' };
  if (status === 429 || key.endsWith('.rateLimited')) return { kind: 'limited' };
  if (key === 'edgeErrors.errors.invalidRequest') return { kind: 'refused' };
  if (status === 422) return { kind: 'invalid', ...(field && { field }) };
  return { kind: 'unavailable' };
}

async function call<T>(
  url: string,
  request: EnquirySubmitRequest,
  schema: z.ZodType<T>,
): Promise<Answer<T>> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'omit',
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body: unknown = await response.json();
    if (!response.ok) return { ok: false, ...failureOf(body) };
    return { ok: true, data: schema.parse(body) };
  } catch {
    return { ok: false, kind: 'unavailable' };
  }
}

export const askToken = (url: string) => call(url, { action: 'token' }, enquiryTokenResponseSchema);

export const sendEnquiry = (
  url: string,
  request: Extract<EnquirySubmitRequest, { action: 'submit' }>,
) => call(url, request, enquirySubmitResponseSchema);
