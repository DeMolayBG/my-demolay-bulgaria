/**
 * What the anonymous forms (`application-submit`, `enquiry-submit`) do against robots and share: the
 * signed start time of a form, and the shape in which its fields reach SQL.
 */
import { constantTimeEqual, hmacHex } from './hmac.ts';

/** One form's token: `purpose` keeps the token of one form from opening another. */
export interface FormRules {
  purpose: string;
  /** The fastest a person fills the form, and how long a token lives. */
  minFillMs: number;
  ttlMs: number;
}

/** `<issued ms>.<hmac>`: the server's own clock, signed, so the browser cannot move it. */
export async function issueFormToken(
  pepper: string,
  rules: FormRules,
  now: number,
): Promise<string> {
  const issued = String(Math.floor(now));
  return `${issued}.${await hmacHex(pepper, `${rules.purpose}:${issued}`)}`;
}

/** Whether the token is ours and the form was open for a human time. */
export async function formTokenOk(
  pepper: string,
  rules: FormRules,
  token: string,
  now: number,
): Promise<boolean> {
  const match = /^(\d{10,16})\.([0-9a-f]{64})$/.exec(token);
  if (!match) return false;
  const [, issued, signature] = match as unknown as [string, string, string];
  const expected = await hmacHex(pepper, `${rules.purpose}:${issued}`);
  if (!constantTimeEqual(signature, expected)) return false;
  const age = now - Number(issued);
  return age >= rules.minFillMs && age <= rules.ttlMs;
}

/** A form's fields for SQL: strings trimmed, absent fields left out. */
export function formFields(input: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    out[key] = typeof value === 'string' ? value.trim() : value;
  }
  return out;
}
