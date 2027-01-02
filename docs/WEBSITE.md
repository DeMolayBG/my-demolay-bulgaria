# The public website (`apps/web`)

The site of DeMolay Bulgaria: Next.js, Bulgarian and English, no sign-in, no cookies. What it shows
and why is in [milestones/M5.md](milestones/M5.md). This page says how to run it, test it and put it
online. Staging set-up is in [STAGING.md](STAGING.md), production in
[PRODUCTION-RUNBOOK.md](PRODUCTION-RUNBOOK.md).

## What it reads and writes

- **Reads:** `public_chapters`, `public_posts` and `public_events`, with the publishable key, on the
  server, at each request. Text of the fixed pages comes from `apps/web/content`.
- **Writes:** only the enquiry form, through the function `enquiry-submit`, which answers
  `WEB_ORIGINS` alone.
- The website never holds the service key.

## Settings

None of them is secret. They are read on the server; the security policy is built from them.

| Name | Meaning |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | the project whose public views are shown |
| `NEXT_PUBLIC_SITE_URL` | the site's own address: canonical links and the sitemap |
| `NEXT_PUBLIC_MEMBER_URL` | the member app; empty leaves out **Log in** and every link to it |
| `NEXT_PUBLIC_ENQUIRY_URL` | `https://<reference>.supabase.co/functions/v1/enquiry-submit` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | the human check of the form; needed once the function has its secret |
| `SITE_INDEXABLE` | `true` only on the production address |
| `WEB_ENV` | `staging` shows the "Draft text" bar; `production` refuses drafts and fixtures |
| `WEB_DATA` | `fixtures` for local work and tests only |

Function settings: `WEB_ORIGINS` (the site's address) and `ENQUIRY_UNDER_14` (`on` or `off`).

## Visitor statistics and loading times

Vercel Web Analytics counts the visits (DECISIONS 2026-12-31) and Vercel Speed Insights measures how fast
the pages load for real visitors (DECISIONS 2027-01-02), both without cookies. The scripts load only on
Vercel, from the site's own address. Each one records only after it is switched on in the Vercel project
(**Analytics, Enable** and **Speed Insights, Enable**) and the site is deployed again. `src/proxy.ts` lets
their addresses through (`src/lib/analytics.ts`). What is recorded is written in `/privacy`; change both
languages if that changes.

## Commands (from the repository root)

```sh
npm run dev -w @demolay-bg/web            # http://localhost:5183
npm test -w @demolay-bg/web
E2E_PORT=6119 npm run test:e2e            # the member app, then the site (port 6219) on fixtures
npm run check:web-content                 # both languages, sources; with WEB_ENV=production no draft
npm run check:bundle -w @demolay-bg/web   # the production build holds nothing it must not

export DM_SLOT=9 DM_STACK=full
scripts/db-slot.sh up && scripts/db-slot.sh reset && npm run stack:prepare
npm run test:e2e:stack -w @demolay-bg/web # the site on port 3000 against the stack
npm run web:recipients -- --local
scripts/db-slot.sh down
```

The bundle scan and the stack suite build into `apps/web/.next`: run one at a time, and not while a
server of the site is running from this folder. The stack suite is not part of CI yet.

## What the tests hold the site to

- Every page, both languages, desktop and phone: no console error, no axe violation, no sideways
  scroll, no request to another host (Turnstile on `/join` excepted), no email address.
- With the stack: a post appears once an adult signs it off and is gone at the next request once the
  sign-off is withdrawn; a minor's post without it never appears; an approved event appears and is
  gone once its title changes; a message from the form reaches the Chairman and is marked answered.
- Speed, on a simulated mid-range phone (Pixel 7 screen, processor four times slower, 1.6 Mbit/s,
  150 ms): largest content within 2.5 s and at most 170 KB of compressed JavaScript on content pages.
  These are measurements of a local server, so hosting delays are not in them.

## The gate

`scripts/web-gate.mjs` checks a running site: every page of the sitemap answers 200 in its language,
the security headers, `noindex`, refusal of other origins, and one enquiry sent, found in the inbox,
marked answered and deleted. It is for a test database: it writes only where the fictional fixtures
are. It is not for production.

```sh
DM_SLOT=9 npm run web:gate -- --local                  # site on http://localhost:3000
GATE_WEB_URL=https://<staging address> npm run web:gate -- --staging
```

`--staging` reads `.env.staging.local` (`STAGING_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN`,
`PERSONA_PASSWORDS`, `APP_ORIGINS`). With a real Turnstile secret on staging no script can send the
form: send it by hand, then run the gate with `GATE_ENQUIRY_NAME=<the first name you typed>`; delete
that enquiry in the member app afterwards.

## Who receives enquiries

`npm run web:recipients` prints, by role and chapter and without names, how many active accounts
receive them. It reads only. It fails when neither the Executive Officer nor the National Secretary
has one. Against a hosted project set `RECIPIENTS_DB_URL` (or `PRODUCTION_DB_URL`) to the session
pooler address; it needs `psql`.
