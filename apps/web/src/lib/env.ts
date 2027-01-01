import { z } from 'zod';

/**
 * The site's settings (docs/milestones/M5.md, Hosting). None of them is secret: the Supabase key is the
 * publishable one, and a secret or service-role key is refused. Read on the server at request time.
 */
const optionalUrl = z
  .union([z.literal(''), z.url()])
  .optional()
  .transform((value) => (value ? value.replace(/\/+$/, '') : undefined));
const optionalText = z
  .string()
  .optional()
  .transform((value) => (value ? value : undefined));

const schema = z
  .object({
    /** `production` refuses fixtures and drafts; `staging` shows the "Draft text" bar. */
    WEB_ENV: z.enum(['development', 'staging', 'production']).default('development'),
    /** `fixtures` serves the fictional data in src/fixtures; never in production. */
    WEB_DATA: z.enum(['supabase', 'fixtures']).default('supabase'),
    SITE_INDEXABLE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    SUPABASE_URL: optionalUrl,
    SUPABASE_PUBLISHABLE_KEY: optionalText.refine((key) => !key || !isSecretKey(key), {
      message: 'must be the publishable key, never a secret or service-role key',
    }),
    NEXT_PUBLIC_SITE_URL: optionalUrl.transform((url) => url ?? 'http://localhost:5183'),
    /** Empty until the member area is open: every link to it is then left out. */
    NEXT_PUBLIC_MEMBER_URL: optionalUrl,
    NEXT_PUBLIC_ENQUIRY_URL: optionalUrl,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: optionalText,
    /** Set by Vercel itself. The visitor statistics exist only there, so they load only there. */
    VERCEL: optionalText,
  })
  .refine((env) => !(env.WEB_ENV === 'production' && env.WEB_DATA === 'fixtures'), {
    message: 'WEB_DATA=fixtures is refused in production',
    path: ['WEB_DATA'],
  });

export type WebEnv = z.output<typeof schema>;

function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const payload = key.split('.')[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: unknown;
    };
    return claims.role === 'service_role';
  } catch {
    return false;
  }
}

/** The checked settings. Throws with the names of the wrong ones, never with their values. */
export function parseWebEnv(source: Record<string, string | undefined>): WebEnv {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid website settings:\n - ${problems.join('\n - ')}`);
}

export function webEnv(): WebEnv {
  return parseWebEnv(process.env);
}
