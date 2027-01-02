# Production runbook: the first apply

For the operator who sets up the production Supabase project for the first time. Production is migrated
without seeds, so it starts empty: no member, no system administrator and only the three hidden placeholder
chapters. This runbook takes it from there to a project that holds the real chapters and members.

Run the steps in order. Do not skip one. Every command runs from the repository folder, on your own Mac.

## Before you start

- Work on a clean checkout of the commit the owner approved for production. `git status` shows nothing.
- Keep every secret in the password manager. Never paste one into a chat, a file inside the repository
  or a command line. The commands below read secrets from the shell environment or from a file outside the
  repository.
- Real data stays outside the repository: the eScribe CSV, the ledger, the events CSV and photos, and the
  private chapters file. `npm run check:no-real-data` guards the repository; it cannot see your Downloads folder.
- Tools: Node 22.18 or newer, the Supabase CLI (`supabase --version`), `psql` and `pg_dump`
  (`brew install libpq`), `openssl`.
- Use the **session pooler** address for the database (Dashboard, Connect). The direct host is IPv6 only.
- Production values, written once in your shell for this session. Do not load `.env.staging.local`:

  ```
  export PRODUCTION_PROJECT_REF=<the project reference>
  export PRODUCTION_DB_URL='postgresql://postgres.<ref>:<password>@<pooler host>:5432/postgres'
  ```

  The Supabase CLI also needs an access token and the database password. Type them into your shell only:

  ```
  read -rs SUPABASE_ACCESS_TOKEN && export SUPABASE_ACCESS_TOKEN      # Dashboard, Account, Access Tokens
  read -rs SUPABASE_DB_PASSWORD && export SUPABASE_DB_PASSWORD
  ```

  The CLI refuses to read `supabase/config.jsonc` while the two hook secrets it names are unset, even for
  commands that never use them. Export these **parse-only placeholders** for steps 3, 5 and 6; they are not
  secrets and they are never sent anywhere (the real values go in through the env-file of step 5):

  ```
  ROOT="$PWD" source scripts/lib/local-hook-secrets.sh   # the fake values of supabase/functions/.env.example
  export SEND_EMAIL_HOOK_SECRET SEND_SMS_HOOK_SECRET
  ```

  Check that the reference is the production project and not staging: `echo $PRODUCTION_PROJECT_REF`, then
  compare it with the address in the dashboard.

Stop at the first FAIL or error. Do not continue to the next step; send the printed line to the maintainers.

## 1. Gate before the apply

```
scripts/production-gate.sh --before-apply
```

Expected: every line PASS (no fictional members, no `env` row, no `tests` schema, no `service_gate_probe`).
On an empty project all four pass, because nothing exists yet.

## 2. Backup

The project is empty now, so this dump is the baseline you can restore to. Later applies repeat it.

```
mkdir -p ~/Documents/demolay-backups
pg_dump --format=custom --no-owner --no-privileges \
  --file ~/Documents/demolay-backups/production-$(date +%Y%m%d-%H%M).dump "$PRODUCTION_DB_URL"
```

`pg_dump` reads the password from the address; if you prefer, export `PGPASSWORD` and remove it from the
address. Verify: `pg_restore --list <file> | head` prints a table of contents. Keep the file outside the
repository and encrypted at rest (FileVault).

## 3. Migrations

```
supabase link --project-ref "$PRODUCTION_PROJECT_REF"
supabase db push --dry-run
supabase db push
```

If the direct database host does not answer (IPv6 only), skip `link` and give the pooler address instead:
`supabase db push --db-url "$PRODUCTION_DB_URL"`.

`db push` applies the migrations only. Seeds never run on production (the seeds are `supabase/seeds/`, loaded
by `db reset` on local stacks and staging; `db push` does not read them). Read the dry run: it lists every
file under `supabase/migrations/` and nothing else.

- **Do not commit `supabase/.remote-applied` yet.** Writing that marker changes how
  `scripts/check-migrations.sh` treats every later migration (band numbers are refused afterwards).
- Later applies use `supabase db push --include-all`, after a rehearsal on a restored production dump
  (restore the latest dump into a scratch database, apply the new migrations there, run the pgTAP and shape
  checks, then apply to production). Per DECISIONS 2026-12-23 "Production goes live after M2d": no marker yet, later applies use --include-all after a rehearsal.

Verify:

```
supabase migration list --linked
```

Every local version has a remote version. Then repeat step 1:

```
scripts/production-gate.sh --before-apply
```

Expected: every line PASS. The database now holds the three placeholder chapters (`066000`, `066998`, `066999`)
and nothing else. Check with `psql "$PRODUCTION_DB_URL" -c "select count(*) from public.members"`: `0`.

## 4. Sign-in settings (Dashboard, Authentication)

`scripts/staging-auth-config.mjs` refuses to touch any project but staging, on purpose. Set these in the
dashboard, one by one, then verify each. The values come from `supabase/config.jsonc` and that script.

| Setting | Value | Where | API field |
|---|---|---|---|
| Site URL | `https://my.demolay.bg` (DECISIONS 2027-01-02), the first entry of `APP_ORIGINS` | URL Configuration | `site_url` |
| Redirect URLs | the same origins as `APP_ORIGINS` (at launch only `https://my.demolay.bg`), comma separated, https only, no wildcard | URL Configuration | `uri_allow_list` |
| Allow new users to sign up | off (members join through the `signup` function) | Sign In / Providers | `disable_signup` = true |
| Confirm email | on | Sign In / Providers, Email | `mailer_autoconfirm` = false |
| Secure email change (confirm on both addresses) | on | Sign In / Providers, Email | `mailer_secure_email_change_enabled` = true |
| Require current password to change it | on | Sign In / Providers, Email | `security_update_password_require_reauthentication` = true |
| Minimum password length | 10 | Sign In / Providers, Email | `password_min_length` = 10 |
| Email OTP length and expiry | 6 digits, 3600 s | Sign In / Providers, Email | `mailer_otp_length`, `mailer_otp_exp` |
| Confirm phone | on | Sign In / Providers, Phone | `sms_autoconfirm` = false |
| SMS OTP expiry | 1800 s | Sign In / Providers, Phone | `sms_otp_exp` |
| Anonymous sign-ins, manual linking | off | Sign In / Providers | |
| Multi-factor: TOTP (authenticator app), enrol and verify | on | Sign In / Providers, Multi-Factor | `mfa_totp_enroll_enabled`, `mfa_totp_verify_enabled` = true |
| JWT expiry | 900 s | JWT Keys / Settings | `jwt_exp` |
| Refresh token rotation | on, reuse interval 10 s | Sessions | `refresh_token_rotation_enabled`, `security_refresh_token_reuse_interval` |
| Rate limit, emails and SMS | 30 an hour each | Rate Limits | `rate_limit_email_sent`, `rate_limit_sms_sent` |
| Hook: Customize Access Token | on, type Postgres function `public.custom_access_token_hook` | Auth Hooks | `hook_custom_access_token_enabled`, `hook_custom_access_token_uri` = `pg-functions://postgres/public/custom_access_token_hook` |
| Hook: Send Email | on, type HTTPS, `https://<ref>.supabase.co/functions/v1/send-email`; generate the secret here | Auth Hooks | `hook_send_email_enabled`, `hook_send_email_uri` |
| Hook: Send SMS | on, type HTTPS, `https://<ref>.supabase.co/functions/v1/send-sms`; generate the secret here | Auth Hooks | `hook_send_sms_enabled`, `hook_send_sms_uri` |

Mail: every auth email (sign-in code, recovery, invitation, email change) goes through the Send Email hook
into the `send-email` function, which sends it over the DeMolay Gmail account (`EMAIL_PROVIDER=gmail`, step 5).
The SMTP page of the dashboard stays empty. If the hook is off, GoTrue falls back to its own limited mailer;
that is wrong for production.

The two hook pages show a secret in the form `v1,whsec_...` once. Copy each one into the password manager;
step 5 sets them as `SEND_EMAIL_HOOK_SECRET` and `SEND_SMS_HOOK_SECRET`.

Verify with a read-only call of the Management API (the token comes from the shell, never from a command
line; it needs `SUPABASE_ACCESS_TOKEN` exported):

```
printf 'Authorization: Bearer %s\n' "$SUPABASE_ACCESS_TOKEN" |
  curl -sS -H @- "https://api.supabase.com/v1/projects/$PRODUCTION_PROJECT_REF/config/auth" |
  node -e 'let t="";process.stdin.on("data",c=>t+=c).on("end",()=>{const a=JSON.parse(t);
    for (const k of ["site_url","uri_allow_list","disable_signup","jwt_exp","password_min_length","mailer_autoconfirm",
      "mailer_secure_email_change_enabled","security_update_password_require_reauthentication","sms_autoconfirm",
      "mailer_otp_length","mailer_otp_exp","sms_otp_exp","rate_limit_email_sent","rate_limit_sms_sent",
      "hook_custom_access_token_enabled","hook_custom_access_token_uri","hook_send_email_enabled","hook_send_email_uri",
      "hook_send_sms_enabled","hook_send_sms_uri"]) console.log(k, JSON.stringify(a[k]))})'
```

Compare each line with the table. The call prints no secret. A field the API names differently is a note for
the maintainers, not a reason to guess.

## 5. Function secrets

Set them from a file outside the repository, so no value reaches the shell history:

```
umask 077
$EDITOR ~/Documents/demolay-backups/production.secrets.env      # NAME=value lines, see the list
supabase secrets set --env-file ~/Documents/demolay-backups/production.secrets.env --project-ref "$PRODUCTION_PROJECT_REF"
```

Then delete the file or keep it only in the password manager. Names, with no values here:

| Name | Value | Source |
|---|---|---|
| `DM_ENV` | `production` (anything else is treated as production, but set it) | fixed |
| `EMAIL_PROVIDER` | `gmail` | fixed |
| `GMAIL_USER` | the DeMolay Gmail address | owner |
| `GMAIL_APP_PASSWORD` | a Google app password, without spaces | owner, from the Google account |
| `EMAIL_FROM_NAME` | `My DeMolay Bulgaria` | owner |
| `EMAIL_FROM` | the display sender; the From address is always `GMAIL_USER` | owner |
| `SMS_PROVIDER` | **`none` at launch** (email code only, DECISIONS 2026-12-23: no SMS provider exists, no text is ever sent). `twilio` once SMS is turned on (see "Turning SMS on later") | fixed at launch |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | leave unset while `SMS_PROVIDER=none`; Twilio's credentials once the provider and its data processing agreement exist | owner, later |
| `APP_ORIGINS` | `https://my.demolay.bg` (no trailing slash, no path). The first entry is the base of every email link; see "The member app goes live at my.demolay.bg" | fixed |
| `CLIENT_IP_HEADER` | `cf-connecting-ip` | fixed |
| `CODE_HMAC_PEPPER`, `CRON_SECRET`, `SCHEDULER_KEY` | each `openssl rand -hex 32` | you, once |
| `SEND_EMAIL_HOOK_SECRET`, `SEND_SMS_HOOK_SECRET` | the `v1,whsec_...` values of step 4 | dashboard |
| `ALERT_EMAIL_TO`, `AUDIT_CHECKPOINT_EMAIL_TO` | the mailboxes that read job alerts and audit checkpoints | owner |
| `EMAIL_DAILY_MAX`, `EMAIL_SYSTEM_RESERVE` | **`300` and `100`** in production (the Gmail account's daily limit decides `EMAIL_DAILY_MAX`; the reserve is what recovery, invitations and alerts can always use). Anonymous sign-up may use at most `EMAIL_SIGNUP_DAILY_MAX` (default 60) a day, and never more than `EMAIL_DAILY_MAX - EMAIL_SYSTEM_RESERVE` (200 here), so a flood of sign-ups cannot stop a password recovery | owner |
| `EMAIL_SIGNUP_DAILY_MAX`, `SIGNUP_IP_DAILY_MAX` | optional; defaults 60 sign-up emails a day for everybody and 20 sign-up starts a day per client address | owner |
| `TURNSTILE_SECRET_KEY` | the Turnstile secret key ("Turnstile", below). With it set every sign-up start and resend is verified with Cloudflare | owner, from Cloudflare |
| `TURNSTILE_DISABLED` | leave unset. `true` only as the explicit choice to run production **without** the human check while no key exists; ignored once `TURNSTILE_SECRET_KEY` is set. Without a secret and without this, production refuses to start a sign-up (fail closed) | owner |
| `SMS_ENABLED`, `SMS_DAILY_MAX_SIGNUP`, `SMS_DAILY_MAX_ACCOUNT`, `SMS_IP_DAILY_MAX`, `SMS_PER_NUMBER_PER_HOUR`, `SMS_ALERT_PERCENT`, `SMS_CODE_MINUTES`, `OUTBOX_BATCH` | optional; the defaults are in `supabase/functions/_shared/core/config.ts` | owner |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | phone notifications (M2j.5): one P-256 key pair as base64url, e.g. from `npx web-push generate-vapid-keys`; the public key also goes to the app as `VITE_VAPID_PUBLIC_KEY`. Without them `push-send` answers 503 and nothing is sent | you, once |
| `VAPID_SUBJECT` | `mailto:` and the DeMolay Gmail address | owner |
| `PUSH_BATCH` | optional; devices per `push-send` run, default 50 | owner |
| `DM_VERSION` | optional; `health` shows it | the deploy |

Never set on production: `SINK_VIEW_TOKEN`, `STAGING_MAIL_ALLOWLIST`. Production refuses a sink and `health`
answers 503. The platform sets `SUPABASE_URL`, `SUPABASE_DB_URL` and the API keys itself. Keep `SCHEDULER_KEY`
equal to what step 7 uses; the cron jobs never hold `CRON_SECRET`.

Verify: `supabase secrets list --project-ref "$PRODUCTION_PROJECT_REF"` lists every name above that you set
(it shows names and digests, never values). A missing name is a failed step.

## 6. Edge functions

Deploy all eighteen functions, every folder in `supabase/functions/` except `dev-sink` and `_shared`, with the
platform JWT check off (each function verifies its caller in code):

```
supabase functions deploy signup resource-download invitation-email claim-send avatar-resize \
  send-email send-sms send-outbox scheduled health payment-checkout payment-webhook \
  application-submit usage-session image-scrub push-send donation-cancel enquiry-submit \
  --no-verify-jwt --use-api --import-map supabase/functions/deno.json \
  --project-ref "$PRODUCTION_PROJECT_REF"
```

A new function must be added to this list (and the count above) in the same PR that adds its folder;
`supabase/scripts-tests/staging.test.ts` fails until it is.

`--use-api` bundles on the Supabase servers: a local Docker bundle of `signup` is about 35 MB and the platform
refuses it (status 413). `--import-map` is required with `--use-api`: without it the server bundler cannot
resolve the bare imports (`zod`, `@supabase/supabase-js`) and refuses the bundle. Then call
`curl -sS "https://$PRODUCTION_PROJECT_REF.supabase.co/functions/v1/health"`: expected `{"ok":true}`. Verify: `supabase functions list --project-ref
"$PRODUCTION_PROJECT_REF"` shows eighteen functions, all ACTIVE, and no `dev-sink`.

## 7. Schedules

Enable the extensions `pg_cron`, `pg_net` and `supabase_vault` (Dashboard, Database, Extensions; `supabase_vault`
is usually on already). The same from the shell:

```
psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 \
  -c "create extension if not exists pg_cron with schema pg_catalog" \
  -c "create extension if not exists pg_net with schema extensions"
```

Then:

```
export SCHEDULE_PROJECT_URL="https://$PRODUCTION_PROJECT_REF.supabase.co"
export SCHEDULE_DB_URL="$PRODUCTION_DB_URL"
read -rs SCHEDULER_KEY && export SCHEDULER_KEY     # paste the SCHEDULER_KEY of step 5
scripts/apply-schedules.sh --dry-run
scripts/apply-schedules.sh
unset SCHEDULER_KEY
```

Verify: `psql "$PRODUCTION_DB_URL" -c "select jobname, schedule, active from cron.job order by jobname"` lists ten
active jobs: `dm-audit-checkpoint`, `dm-auth-orphans`, `dm-digest-daily`, `dm-digest-daily-retry`,
`dm-digest-weekly`, `dm-digest-weekly-retry`, `dm-outbox`, `dm-purge`, `dm-senior-transition`,
`dm-sweep-storage` (`supabase/ops/README.md` has the times). A paused project runs no cron.

## 8. The first system administrator

Nothing on production can create the first administrator, so a service-role function does it, once
(`public.service_bootstrap_first_admin`, migration `20260101930400`). It refuses (PT409) as soon as any
system administrator exists.

The administrator's sign-in account is created **without a password**: the script calls the admin API
`createUser` with a confirmed email and no password. The person then opens the sign-in page, chooses
"Forgot password" and sets their own password through the recovery email. No password, link or code passes
through the script, the shell or the logs. (If the person already has an account, for example from an invitation, the
script finds it by email and does not create one.)

Secret handling: the service-role (secret) key comes from Dashboard, Settings, API Keys. Type it into your own shell only.

```
export SUPABASE_URL="https://$PRODUCTION_PROJECT_REF.supabase.co"
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY

# dry run: checks the arguments, contacts nothing
node scripts/production-bootstrap/index.ts admin --email <their email> --first-name <name> --last-name <name> --create-user

# apply
node scripts/production-bootstrap/index.ts admin --email <their email> --first-name <name> --last-name <name> \
  --create-user --apply --confirm-project "$PRODUCTION_PROJECT_REF"
```

The script prints the masked email and the user id. Note the user id: step 11 needs it.

Verify:

```
psql "$PRODUCTION_DB_URL" -c "select count(*) from public.role_assignments where role='sysadmin' and ended_at is null"
```

Expected `1`. The audit log holds two rows for it, `member.admin_bootstrapped` and `role.assigned` (one row
per guarded table type, which the database requires). Then the person sets a password ("Forgot password"),
signs in and sees the administration area. Check that the email arrives from the DeMolay Gmail account; if it
does not, the problem is step 4 (Send Email hook) or step 5 (Gmail secrets), not this step.

Run it a second time only to prove the lock: it must abort with "A system administrator already exists".

## 9. The five real chapters

The migration maps the registry codes of the five chapters only if the chapters exist, and they do not.
`chapters` creates them through the same validation and writer as the administration screen (audited
`chapter.created`) and maps their registry codes (audited `chapter.code_mapped`). It is idempotent by slug.

Prepare the private file outside the repository. Start from the example and put the real meeting
schedule, venue and address in it; the example holds fictional text only:

```
cp scripts/production-bootstrap/chapters.example.json ~/Documents/demolay-import/chapters.json
$EDITOR ~/Documents/demolay-import/chapters.json
node scripts/production-bootstrap/index.ts chapters --file ~/Documents/demolay-import/chapters.json
node scripts/production-bootstrap/index.ts chapters --file ~/Documents/demolay-import/chapters.json \
  --actor-email <the administrator's email> --apply --confirm-project "$PRODUCTION_PROJECT_REF"
```

The dry run checks every entry (the slug must be one of the five, with its own code: `sveta-sofia` 066033,
`sv-anastasia` 066036, `kapitan-petko-voyvoda` 066037, `tsarevgrad-tarnov` 066038, `sv-arhangel-mihail`
066039). The apply refuses a file inside the repository.

Verify:

```
psql "$PRODUCTION_DB_URL" -c "select (select count(*) from public.chapters where kind='chapter') as real_chapters, (select count(*) from public.registry_chapter_codes) as codes"
```

Expected `5` and `8` (five real codes and the three placeholders). Running the command again reports five
chapters unchanged.

## 10. People import

Follow `scripts/people-import/README.md`. In short:

```
node scripts/people-import/index.ts --csv ~/Documents/demolay-import/escribe.csv \
  --ledger ~/Documents/demolay-import/ledger-dm26.csv --overrides ~/Documents/demolay-import/overrides.json \
  --report-dir ~/Documents/demolay-import/report
```

Read the report with the owner. Apply only when the owner says yes to the counts in the report:

```
node scripts/people-import/index.ts ...same arguments... --apply --actor-email <the administrator's email> --confirm-production
```

The script asks you to type the project reference. It creates no account and sends no email. Verify that the
applied counts equal the report, and `psql "$PRODUCTION_DB_URL" -c "select count(*) from public.person_records"`
equals the number of people in the report. The administrator's own member row is not a person record; the
import does not touch it.

## 11. Events import

```
node scripts/events-import/index.ts --csv ~/Documents/demolay-import/events.csv --photos-dir ~/Documents/demolay-import/photos
node scripts/events-import/index.ts --csv ... --photos-dir ... --apply --actor-email <the administrator's email> \
  --organizer-user-id <the user id of step 8> --confirm-project "$PRODUCTION_PROJECT_REF"
```

Dry run first, fix every listed problem, then apply with the owner's yes. The chapter codes of step 9 must exist.

## 12. The full production gate

```
export PRODUCTION_PROJECT_URL="https://$PRODUCTION_PROJECT_REF.supabase.co"
read -rs CRON_SECRET && export CRON_SECRET          # the CRON_SECRET of step 5
scripts/production-gate.sh
unset CRON_SECRET
```

On day one two checks fail, and that is expected: **audit checkpoint in the last 26 hours** and **every job
ran in the last 26 hours**. Both need the scheduler to have run: the audit checkpoint runs at 02:30 UTC, and
the five jobs the gate counts (`purge`, `sweep-storage`, `audit-checkpoint`, `auth-orphans`, `senior-transition`)
run between 01:10 and 03:55 UTC. Run the gate again the next morning, after 04:00 UTC; both checks must then
PASS. Every other line, including "health ok with real providers", must PASS on day one. That health check
needs the Gmail secrets (step 5). At launch the SMS provider is `none`, which the check accepts **only while the
database switch is off** (the line "phone verification switch" shows it); with the switch on it needs `twilio`.

## The member app goes live at my.demolay.bg

The member app's production address is **`https://my.demolay.bg`**, a subdomain of the owner's domain
`demolay.bg` (DECISIONS 2027-01-02). No new domain is bought. The public website is at `demolay.bg` and
`www.demolay.bg` and links to the app through `NEXT_PUBLIC_MEMBER_URL` (M5, below).

**Why a subdomain and not `demolay.bg/app`.** The member app and the website are two separate programs
(a Vite app and a Next.js site) in two Vercel projects. On its own host each one keeps its own security
policy (CSP), its own cookies and storage, and its own service worker: the app is installable (PWA) with
scope `/`, which only works when it owns the whole host, and phone notifications are tied to the host. Each
is deployed, rolled back and switched off on its own. A path rewrite would put both behind one project,
share the origin (a website script could read the signed-in member's session) and force one policy on both.
The subdomain costs nothing: one DNS record.

**Before you start.** Steps 1 to 8 are done: the database is migrated, the sign-in settings and the function
secrets are set, the functions are deployed and the first system administrator has an account (the smoke
test below needs a real sign-in). Database changes always go first: once this project exists, every merge
to `main` deploys the app at once, while migrations are applied by hand.

Run these in order:

- [ ] 1. **The Supabase host in the security policy.** `apps/member/vercel.json` names exactly one Supabase
  project in `connect-src` and `img-src` (today `acysokrrrlhdkurbooqu.supabase.co`, DECISIONS 2026-12-23,
  "CSP narrowed"). Check that it equals `$PRODUCTION_PROJECT_REF`:
  `grep -o '[a-z0-9]*\.supabase\.co' apps/member/vercel.json | sort -u`. If it differs, change it in a PR
  to `main` first; otherwise the app loads but sign-in and images are blocked by the browser.
- [ ] 2. **The Vercel project.** On the owner's Vercel account: Add New Project, the same GitHub repository,
  **Root Directory** `apps/member`, framework Vite (`apps/member/vercel.json` sets the build). Settings:
  - Git: **Production Branch** `main`; Ignored Build Step `[ "$VERCEL_GIT_COMMIT_REF" != "main" ]`, so only
    `main` builds (no preview builds of other branches).
  - Functions, region: Frankfurt (`fra1`). The app is static files served from Vercel's edge, so this only
    keeps the project consistent with the website; no code is needed for it.
  - Deployment Protection: **Vercel Authentication off** for production (members must reach the page).
  - The staging project stays as it is (Production Branch `staging`, STAGING.md); never point this one at
    the staging Supabase project.
- [ ] 3. **Environment variables**, scope **Production** only. None is secret; all ship to the browser.

  | Name | Value |
  |---|---|
  | `VITE_DATA_SOURCE` | `supabase`. **Unset builds the demo with fictional data** (the mock is the default) |
  | `VITE_DEMO_MODE` | `false` |
  | `VITE_FUNCTIONS_ENABLED` | `true` (without it sign-up, downloads and invitations say "not connected yet") |
  | `VITE_SUPABASE_URL` | `https://<PRODUCTION_PROJECT_REF>.supabase.co` |
  | `VITE_SUPABASE_ANON_KEY` | the **publishable** key (Dashboard, Project Settings, API Keys). Never the secret or service-role key: the build refuses it |
  | `VITE_TURNSTILE_SITE_KEY` | the site key of the one Turnstile widget ("Turnstile", below), whose hostnames include `my.demolay.bg` |
  | `VITE_VAPID_PUBLIC_KEY` | the public half of the VAPID pair of step 5 (`VAPID_PUBLIC_KEY`) |
  | `VITE_LEGAL_PRIVACY_CONTACT`, `VITE_LEGAL_YOUTH_CONTACT` | the contacts of the privacy notice; `npm run check:legal -- --env` checks them |
  | `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT` | optional, only if error reporting is used (`production`); the CSP allows `*.ingest.de.sentry.io` |

  Leave unset: `VITE_PHONE_VERIFICATION` (email code only at launch, "Email code only" below) and
  `VITE_PAYMENTS_STRIPE` (`off` until the Stripe account exists). Every change to a `VITE_` variable needs a
  new deployment (Deployments, Redeploy), because Vite writes the values into the build.
- [ ] 4. **Deploy once** (Deployments, Redeploy of the newest `main` build) and open the project's own
  `*.vercel.app` address in a private window: the sign-in page loads with no Vercel login page and no console
  error.
- [ ] 5. **Add the domain in Vercel first.** Project, Settings, Domains, Add: `my.demolay.bg`. Vercel shows
  "Invalid Configuration" and the record it wants. Add it here **before** the DNS record: a DNS record that
  points at Vercel while no project claims the name could be claimed by someone else. If Vercel also asks
  for a `TXT` record named `_vercel` (it does when the domain is already used in another Vercel account),
  add that too; keeping the website and the app in the same Vercel account avoids it.
- [ ] 6. **The one DNS record (the owner).** DNS for `demolay.bg` is at the registrar's basic name servers
  (`redirns1.bgdns.net`, `redirns2.bgdns.net`). Today there is no `my` record and no wildcard, so this adds a
  new record and replaces nothing. In the registrar's DNS panel add:

  | Type | Name (host) | Value | TTL |
  |---|---|---|---|
  | `CNAME` | `my` | exactly the target Vercel shows on the Domains page (usually `cname.vercel-dns.com.`, sometimes a project-specific `….vercel-dns-0xx.com.`) | 300 or the panel's default |

  Some panels want the full name `my.demolay.bg.` instead of `my`, and a trailing dot on the value. **Do
  not touch** the apex `A` record (`109.228.44.57`, the old WordPress host, until the website moves), the
  `www` record or the `MX` record (`20 mx2.bgdns.net`); mail must keep working.

  If the panel cannot hold a `CNAME` for a subdomain:
  - **Fallback 1:** an `A` record, name `my`, value the IP address Vercel shows for an A record on the same
    Domains page. Use exactly what Vercel shows; do not copy an address from elsewhere.
  - **Fallback 2:** move DNS to a full DNS host (for example Cloudflare DNS, free, DNS only, no proxy). First
    copy **every** record from the registrar's panel, the `MX` record above all, then `A` for the apex and
    `www`, and any `TXT` (SPF, verification) records. Check them on the new host, and only then change the
    name servers at the registrar. Then add the `CNAME` there. With Cloudflare, set the `my` record to
    "DNS only" (grey cloud), or Vercel cannot issue its certificate.
- [ ] 7. **Verify the DNS and the certificate.**
  - `dig +short my.demolay.bg CNAME @redirns1.bgdns.net` prints the target (for the A fallback,
    `dig +short my.demolay.bg A` prints Vercel's address). Public resolvers follow within the TTL.
  - `dig +short demolay.bg MX` still prints `20 mx2.bgdns.net.`
  - The Domains page in Vercel shows "Valid Configuration"; Vercel then issues the certificate itself
    (Let's Encrypt; `demolay.bg` has no `CAA` record, so nothing blocks it), usually within minutes.
  - `curl -sSI https://my.demolay.bg/ | grep -iE '^(HTTP|content-security-policy|x-robots-tag|strict-transport)'`:
    `200`, the CSP of `apps/member/vercel.json`, `X-Robots-Tag: noindex, nofollow` and HSTS.
  - Optionally, in Vercel Domains, add the project's `*.vercel.app` address as a redirect to
    `https://my.demolay.bg`, so nobody installs the app or subscribes to notifications on the wrong host
    (both are tied to the host, and `APP_ORIGINS` refuses the other one).
- [ ] 8. **Supabase Auth URL settings** (step 4): Site URL `https://my.demolay.bg`, Redirect URLs
  `https://my.demolay.bg`. Re-run the read-back of step 4 and compare `site_url` and `uri_allow_list`.
  Sign-in emails carry a code, not a link, and the app sends no `redirectTo`, so these do not build any
  email link; they are set so GoTrue never falls back to a default address.
- [ ] 9. **Function secrets** (step 5): `APP_ORIGINS=https://my.demolay.bg`, exactly that: https, no
  trailing slash, no path (with anything else the functions refuse their configuration and every call fails). It is the one list the
  browser app may call from (CORS), and its first entry is the base of every link the functions write:
  invitation and claim links (`/invite/…`), notification and digest emails (`/events/…`,
  `/notifications`), and the return pages of card payments (`/donate`, `/dues`). `WEB_ORIGINS` stays the
  website's list (`https://demolay.bg,https://www.demolay.bg`) and is only read by `enquiry-submit`; never
  put the website into `APP_ORIGINS` or the app into `WEB_ORIGINS`. Keep `VAPID_SUBJECT` as `mailto:` and the
  DeMolay Gmail address; it does not depend on the host. Set them with
  `supabase secrets set --env-file … --project-ref "$PRODUCTION_PROJECT_REF"`. Secrets take effect on the
  next call of a function, so no function needs a redeploy for a changed secret ("Rotating secrets"). Deploy
  functions (step 6, every function except `dev-sink`) only when their code changed.
- [ ] 10. **Smoke test** on a phone and a computer, in a private window at `https://my.demolay.bg`:
  - Sign in as the system administrator; no console error, and the browser's address stays on
    `my.demolay.bg`.
  - Send a **new** invitation to a mailbox you can read; its link starts with `https://my.demolay.bg/invite/`
    and opens the invitation page. (An invitation sent before `APP_ORIGINS` was set carries the old address;
    send it again.)
  - Sign-up page: the Turnstile "Security check" box appears and the button works once it is solved.
  - In the notification settings turn on phone notifications (on iPhone only after "Add to Home Screen"),
    allow them, and have something send you a notification (for example a chat message from a second
    account); the phone shows it and tapping it opens `my.demolay.bg`.
  - `curl -sS "https://$PRODUCTION_PROJECT_REF.supabase.co/functions/v1/health"` answers `{"ok":true}`.

Rollback: remove the domain from the Vercel project, or the `my` record at the registrar. Nothing else
depends on it; the database and the website are not affected.

## Launch invitations (claim links at go-live)

On go-live day every pre-loaded person gets a claim link by email, to turn their registry record into an account.
`scripts/launch-invites` runs the whole operation from one command. It is a dry run by default, sends in throttled
chunks, is safe to run again, and picks up where a stopped run left off (DECISIONS 2027-01-02 "Launch invitations").
It does not depend on the rollout waves: everyone who is eligible is in, whatever their wave. The admin Waves page
keeps working as before.

**Who gets a link:** every record that is not claimed and has its own email address and a DeM ID. A record
**without an email** or **without a DeM ID** gets nothing (`signup_start` refuses a claim without a DeM ID). The
dry run lists those records by record id (and DeM ID), so the owner can fix them in the registry. Never give a
record a DeM ID by matching names: IDs come only from DeMolay International. People who are **not in the
registry** (the owner's extra list) are invited one by one from the app's Invitations screen. That list stays in
the intake folder and never goes into the repository. **But a person without a DeM ID cannot finish signing up
today:** `signup_start` asks every member who is not a parent for a DeM ID (`signup.errors.demIdRequired`). This
applies to an invitation too. The owner must decide how these people join before they are invited (DECISIONS
2027-01-02 "Launch invitations", item 6). A record whose address or DeM ID is already held by another invitation
(a sibling sharing a parent's address, a staff invitation) is counted and listed, not sent.

**Prerequisites** (all of them, in this order):

- [ ] The app is live at `https://my.demolay.bg` ("The member app goes live at my.demolay.bg", all ten steps and
  the smoke test). `APP_ORIGINS=https://my.demolay.bg` exactly, because its first entry is the base of every claim
  link. A link mailed before that carries the old address.
- [ ] The privacy notice is published at `/privacy` and approved by counsel. The launch versions of the legal
  texts are live (`npm run check:legal -- --env`).
- [ ] The Gmail secrets are set (step 5: `EMAIL_PROVIDER`, the Gmail address and app password), and a test
  invitation from the Invitations screen reached a mailbox you can read.
- [ ] `EMAIL_DAILY_MAX` fits the Gmail account. A normal Gmail account sends about 500 a day; keep
  `EMAIL_DAILY_MAX` at `300` or below. Google Workspace allows about 2000; you may raise it to `1500`.
  Launch links may use only `EMAIL_DAILY_MAX - EMAIL_SYSTEM_RESERVE - EMAIL_SIGNUP_DAILY_MAX` a day (140 with
  300, 100 and 60). The reserve stays free for recoveries and alerts, and the sign-up slice for the sign-in codes
  of the people who claim. With 210 people that is two days of links. Each claimant also needs one code email,
  out of the sign-up slice of 60 a day. If many people claim on day one, raise `EMAIL_SIGNUP_DAILY_MAX` (and
  `EMAIL_DAILY_MAX` with it) for that week.
- [ ] Migration `20260101985700_launch_invites.sql` is applied (step 3) and `claim-send` is deployed from this
  version (step 6, `supabase functions deploy claim-send ...` with the same flags).
- [ ] Your shell has `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and (to send) `CRON_SECRET`, read from the
  secrets file outside the repository. The script never prints them.

**1. Dry run** (reads only, writes nothing):

```
node scripts/launch-invites/index.ts --actor-email <the system administrator's email>
```

It prints counts per chapter: to send, claimed, link still valid, sent recently, failed (retried by the next run),
being sent, unknown delivery, address in use, no email and no DeM ID. It also prints the DeM IDs the next run would
send, in order, and the records without an email or a DeM ID. It never prints a name, an email address or a link.
Read the counts with the owner, and fix the registry (`/admin/people`) before sending, where the owner wants to.
`--chapter <uuid>` limits everything to one chapter, so a first test can go to a small chapter.

**2. Send** (the batches):

```
node scripts/launch-invites/index.ts --actor-email <...> --max 140 --apply --confirm-project "$PRODUCTION_PROJECT_REF"
```

- It sends at most `--max` links (default 100, at most 1000). It sends them in chunks of at most 25 through
  `claim-send` (the function holds the Gmail secrets), with `--pause 5` seconds between chunks. Each link is one
  `person.claim_sent` audit row, with ids only.
- It stops by itself when everyone has been sent, when the day's launch budget or the sender stops a chunk
  ("Run the same command again tomorrow"), or when three chunks in a row deliver nothing (exit code 1: check
  Gmail). Ctrl-C stops after the chunk in progress.
- **Run the same command again** the next day until "to send" is 0. A person is never mailed twice within
  `--days` (default 14) of their last delivered link. A link that failed, or that was not mailed because the
  budget ran out, is sent again by the next run that starts 15 minutes later or more.
- **Unknown delivery:** if a chunk is lost between creating the links and recording the outcome (a function
  crash or timeout), its people are listed as "unknown delivery" after 15 minutes and are **not** sent again on
  their own. Check the Gmail "Sent" folder, then resend one person at a time with
  `--person <record id> --force --apply ...`, or leave them.

**3. Watch:**

- The Foundation Gmail account: **Sent** shows each link. **Inbox** gets the bounces ("Address not found",
  "Delivery Status Notification"). A bounce names the address. Find the person in `/admin/people` and fix or
  clear the email. Then send the new link with `--person <record id> --force --apply ...`. The link to the old
  address is revoked, and the new one goes to the corrected address.
- `supabase functions logs claim-send --project-ref "$PRODUCTION_PROJECT_REF"`: one `launch_batch` line per
  chunk, with counts only, and `email_failed` lines with a reason code (`smtp_auth_failed` is the app password,
  `smtp_quota` is Gmail's daily limit).
- The dry run again, at any time: the counts move from "to send" to "link still valid", and then to "claimed" as
  people sign in.
- Claim links do not go through `email_outbox`; the outbox carries the notifications. Watch it for the parents:
  `psql "$PRODUCTION_DB_URL" -c "select key, state, last_error, count(*) from public.email_outbox where created_at > now() - interval '1 day' group by 1, 2, 3"`.
  See the note on parent invitations in DECISIONS 2027-01-02 "Launch invitations". A minor's claim queues the
  parent's invitation there, and until that is fixed those rows end as `skipped / no_address`.

**4. Resend (reminders):** two weeks later, people who have not claimed yet can get a new link. The new link
replaces the old one, which stops working:

```
node scripts/launch-invites/index.ts --actor-email <...> --resend            # dry run: how many
node scripts/launch-invites/index.ts --actor-email <...> --resend --max 140 --apply --confirm-project "$PRODUCTION_PROJECT_REF"
```

`--resend` includes people whose link is still valid, if it was delivered more than `--days` ago. `--force`
ignores `--days` and the unknown state and re-sends to **everyone** not claimed, so use it only with
`--person <record id>` (one record) and after a dry run with the same options. The dry run prints record ids.

## The public website goes live (M5)

The owner's decision is to publish as soon as the site is ready, without waiting for M6. The site
holds no member data, but **its enquiries are read in the production member app**. In this order; do
not point the domain before step 8.

- [ ] 1. **Database and functions.** A rehearsal and a backup (steps 1 and 2), then the M5 migrations
  (step 3). Set `WEB_ORIGINS=https://demolay.bg,https://www.demolay.bg` and `ENQUIRY_UNDER_14=off` as
  function secrets (step 5), deploy `enquiry-submit` with `scheduled` (step 6, the same flags), and
  run step 7 again for the job `dm-enquiries-daily`.
- [ ] 2. **People to answer.** The Executive Officer, the National Secretary and, as far as possible,
  the Chairmen have production accounts and can open the inbox. `npm run web:recipients` passes
  ([WEBSITE.md](WEBSITE.md)). Without this nobody would see an enquiry.
- [ ] 3. **A production address for the member app**, `https://my.demolay.bg`, on the owner's Vercel
  account, so those people can sign in ("The member app goes live at my.demolay.bg", below). While the member
  area is not open to everyone, leave `NEXT_PUBLIC_MEMBER_URL` empty; once it is, set
  `NEXT_PUBLIC_MEMBER_URL=https://my.demolay.bg` in the website's project and redeploy it.
- [ ] 4. **Text.** Every file in `apps/web/content` is `approved`, the figures have their sources, and
  `WEB_ENV=production npm run check:web-content` passes (the production build runs it).
- [ ] 5. **Counsel** has approved `/privacy`. `ENQUIRY_UNDER_14=on` only if counsel agreed.
- [ ] 6. **Turnstile**: the one widget of "Turnstile" below, with `demolay.bg` and `www.demolay.bg` among its
  hostnames (site key in the website's project first, then the secret; production refuses enquiries without it). The Vercel plan question (M5, Q4) is settled.
- [ ] 7. **Old site.** A full backup of the old WordPress site and its database is kept outside the
  repository, encrypted: it has a member login, so it may hold personal data. The owner decides what is
  kept and for how long.
- [ ] 8. **Domain.** A production project for `apps/web` (root `apps/web`, Frankfurt; its production
  branch is `main`, so remove or change `ignoreCommand` in `apps/web/vercel.json` in a PR first), with
  `WEB_ENV=production`, `SITE_INDEXABLE=true`, `NEXT_PUBLIC_SITE_URL=https://demolay.bg` and the other
  settings of WEBSITE.md, and Web Analytics enabled in the project. Then the owner points `demolay.bg` and `www` at it. **Mail records are not
  touched.** The old hosting stays on for two weeks.
- [ ] 9. **Old addresses** that search engines know redirect to the nearest new page or the home page.
  Only the addresses are taken from the old sitemap, nothing else.
- [ ] 10. **The old form's outside service** (FormSubmit) is switched off and its stored messages are
  deleted.
- [ ] 11. The new address is submitted to Google Search Console, and one real enquiry is sent and
  answered as a test. Check the headers and that pages are indexable (`robots.txt` allows).

The website's gate (`npm run web:gate`) is for staging only: it needs the fictional fixtures.

## Email code only, and turning SMS on later

At launch the project has no SMS provider. Members confirm their identity (sign-up, claiming a pre-loaded record,
an invitation sign-up) with the **email code only**, and the phone number they give is saved **without a code and
marked unverified**. A phone change on the profile is saved at once, also unverified. The officers' verification
queue shows "Phone not verified". The SMS code is fully built and comes back by flipping the switch; it has one
source of truth per layer:

| Layer | Switch | Default |
|---|---|---|
| Database (signup, claim, profile change, queue) | row `phone_verification` in `internal.settings`; only the value `on` turns SMS on | no row = off |
| Edge functions | `SMS_PROVIDER` (`none` or `twilio`); the `signup` function asks the database, never its own flag | `none` in production |
| App (screens) | `VITE_PHONE_VERIFICATION` (`true` or `false`), a build variable of the Vercel production project | off |

So at launch: **do nothing for SMS**. Set `SMS_PROVIDER=none` in step 5, leave the three Twilio secrets unset, do
not set `VITE_PHONE_VERIFICATION`, and insert no settings row. Step 4 stays as written (the Send SMS hook and its
secret stay configured; no text is requested while the switch is off).

**A missing row means off.** Any environment that already runs with SMS on (a staging project with a provider, a
local stack the full-stack suites use) must insert the row `phone_verification = 'on'` **before or together with**
the migration `20260101930410_phone_verification_switch`; otherwise SMS turns off when it is applied. Local stacks
get it from `scripts/stack-prepare.mjs`. The production gate prints the switch as the line "phone verification
switch" (`on` or `off`), so check it after every apply.

### Turning SMS on later

1. Get the SMS provider and its data processing agreement; put `SMS_PROVIDER=twilio` and the three Twilio secrets
   into the function secrets (step 5) and redeploy `signup`, `send-sms` and `health` (step 6).
2. Set the Twilio credentials in the dashboard's Phone provider settings if Supabase asks for them for the Send SMS
   hook, and re-run the read-back of step 4.
3. Turn the database on (one statement, no migration):
   `insert into internal.settings (key, value) values ('phone_verification', 'on') on conflict (key) do update set value = excluded.value;`
4. Set `VITE_PHONE_VERIFICATION=true` in the Vercel production project and redeploy the app.
5. Run the gate (step 12): the line "phone verification switch" must say `on` and "health ok with real providers"
   needs `twilio`. Try a sign-up and a profile phone change with a real number.

Turn the database step and the app step on together: a signup started while the database says on and the app says
off would ask for a code the form does not show. Numbers saved unverified stay unverified; the member confirms
them with the next phone change. To go back, set the row's value to `off` (or delete it) and unset the app variable.

## The beta chapter questionnaire (switch)

During the beta every signed-in person who belongs to a chapter can be offered a short questionnaire about their chapter (details, events, anything missing). It is **off** after the migrations (`20260101930500` and `20260101930510`): the row `chapter_questionnaire` in `internal.settings` reads `off`, and a missing row also means off. Nobody sees the Home card and `chapter_questionnaire_save` refuses answers until it is on.

Turn it on (SQL editor, one statement; no migration needed):

```sql
insert into internal.settings (key, value) values ('chapter_questionnaire', 'on') on conflict (key) do update set value = excluded.value;
```

Turn it off again with the same statement and `'off'`. The system administrator can also use the switch on Administration > Chapter questionnaire (the audited function `chapter_questionnaire_set_enabled`), which writes the same row.

The administrator reads every answer there, compares them with the chapter as it is, copies a chosen value through the audited chapter update ("Apply") and marks the chapter reviewed. Proposed events are created by hand in the event editor. Answers hold free text from members: the audit log records only which questions were answered, never the text.

## Turnstile (the human check of sign-up)

Cloudflare Turnstile keeps automatic sign-ups out. It is free and needs a Cloudflare account, not a Cloudflare
website. The owner does this once:

1. Cloudflare dashboard, Turnstile, Add widget. Name: `My DeMolay Bulgaria`. Hostnames: `my.demolay.bg`,
   `demolay.bg` and `www.demolay.bg` and, if you want to test it there, `localhost`. Widget mode: Managed.
   **One widget for the member app and the website.** The functions hold one `TURNSTILE_SECRET_KEY`, used by
   `signup` and `application-submit` (member app) and by `enquiry-submit` (website). A token is only accepted with
   the secret of the widget that issued it, so a second widget would break one of the forms. The same site key
   goes into the app (`VITE_TURNSTILE_SITE_KEY`) and the website (`NEXT_PUBLIC_TURNSTILE_SITE_KEY`).
2. Copy the **site key** (public) and the **secret key** into the password manager.
3. Secret key to the functions: add `TURNSTILE_SECRET_KEY=<secret key>` to the secrets file of step 5 and run
   `supabase secrets set --env-file ... --project-ref "$PRODUCTION_PROJECT_REF"` again. No redeploy is needed.
4. Site key to the app: in the Vercel production project add the variable `VITE_TURNSTILE_SITE_KEY=<site key>`
   and redeploy (the site key is public by design; it is the only Turnstile value in the browser).
5. Verify: open the sign-up page in a private window. The "Security check" box appears above "Create account";
   the button works once it is solved. `curl -sS -X POST "https://$PRODUCTION_PROJECT_REF.supabase.co/functions/v1/signup" -H 'content-type: application/json' -d '{"action":"resend","signupId":"00000000-0000-4000-8000-000000000000"}'`
   answers 403 `humanCheckFailed` (no token), not 200.

Order matters: the secret without the site key locks every visitor out of sign-up (they cannot get a token);
the site key without the secret is harmless (the token is ignored). So set the **site key first**, redeploy, then
the secret. To launch before the keys exist, set `TURNSTILE_DISABLED=true` and remove it when the keys are in.
Without a key and without that switch, production answers 503 to a sign-up start on purpose. Local stacks and
staging skip the check when no secret is set. The Content Security Policy already allows
`challenges.cloudflare.com` (`apps/member/vercel.json`).

## Two-step sign-in (authenticator app)

Required (DECISIONS 2026-12-23, "Security hardening after the audit") for the system administrator, every
national role except the general advisor (executive director, national representative, national MC, secretary,
coordinator, treasurer) and anyone who holds `person.read`, `system.manage` or `integration.manage`. It is on
in the database only when the switch row exists, so the migration cannot lock anybody out by itself.

Turning it on:

1. Step 4: MFA TOTP enrolment and verification on (`mfa_totp_enroll_enabled`, `mfa_totp_verify_enabled`).
2. Deploy the app that has the enrolment screen (it ships with the same release as the migration).
3. Each person in the groups above signs in and scans the QR code with an authenticator app (or types the
   key shown under it), then types the first code. Until the switch is on they can skip nothing; they are simply
   not yet required. Do the owner's own account first.
4. When every one of them has enrolled, turn enforcement on:

   ```
   psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 -c \
     "insert into internal.settings (key, value) values ('mfa_enforcement', 'on') on conflict (key) do update set value = excluded.value"
   ```

   From then on a required user whose session has not passed the code step has only the rights of a plain
   member of their type, whatever role they hold (the database decides, not the screen). To switch off in an
   emergency: the same statement with `'off'`.

### Recovery

- **Someone else lost their phone.** A system administrator (signed in with the code step) opens the person in
  the member list and resets their two-step sign-in; the call is `public.mfa_reset(user_id, reason)`, writes
  the audit entry `mfa.reset` with the reason, removes every factor and ends the person's sessions. The person
  signs in again and enrols a new device. The administrator cannot reset their own factors.
- **The owner (or the only administrator) lost their phone.** Nobody can sign in with the code step, so use the
  database as its owner. Find the account, then remove the factors and the sessions:

  ```
  psql "$PRODUCTION_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
  begin;
  -- check this is the right person before going on
  select u.id, m.display_name_en, m.status from auth.users u join public.members m on m.user_id = u.id
    where lower(u.email) = lower('<the email>');
  delete from auth.mfa_factors where user_id = '<user id>';
  select internal.revoke_sessions('<user id>');
  commit;
  SQL
  ```

  Replace `<the email>` and `<user id>`, and run only after you checked the person by another channel (a call).
  The next sign-in goes to the enrolment screen. This path leaves no audit entry, so write down who asked, when and why. With a second
  enrolled administrator use the app's reset instead; it is audited.

- **Recovery by design:** keep at least two enrolled system administrators, so one lost phone never needs the
  database.

## Rotating secrets

Rotate on a schedule (once a year) and at once when a value was seen by someone who should not have it (a
screenshot, a chat, a laptop that was lost). Generate with `openssl rand -hex 32`, write it to the password
manager first, then set it. `supabase secrets list` shows digests, never values, so compare digests to confirm.
Secrets take effect on the next call of a function; no redeploy.

| Secret                                           | How to rotate                                                                                                                                                         | What it affects                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CRON_SECRET`                                    | `supabase secrets set CRON_SECRET=<new> --project-ref "$PRODUCTION_PROJECT_REF"`                                                                                      | Only the manual calls of the operator (the production gate, step 12). The cron jobs never hold it. Nothing else changes                                                                                                                                                                                                                                                                                                                                             |
| `SCHEDULER_KEY`                                  | Set the new value as a function secret, then run `scripts/apply-schedules.sh` with the same new value (step 7), which writes it into the vault and the ten jobs       | Between the two steps the scheduled jobs answer 401 and the outbox waits; the next run after step 2 takes up the backlog. Do both within a few minutes                                                                                                                                                                                                                                                                                                              |
| `SEND_EMAIL_HOOK_SECRET`, `SEND_SMS_HOOK_SECRET` | Dashboard, Authentication, Hooks: generate a new secret on the hook, copy it, `supabase secrets set` it at once                                                       | Until both sides agree every sign-in email (code, recovery, invitation) fails with a clear error; the person tries again. Do it when few people are signing in                                                                                                                                                                                                                                                                                                      |
| `CODE_HMAC_PEPPER`                               | `supabase secrets set CODE_HMAC_PEPPER=<new> ...` when nobody is signing up                                                                                           | Every code and counter hash made with the old value stops matching: a sign-up that is in progress (30 minutes) must be started again, invitation and claim codes not yet used are refused and must be re-sent, and the daily counters (limits per address, email and SMS budgets) start from zero for the day. It protects nothing stored forever, so there is no data to re-encrypt. Never lose it without replacing it: a missing pepper makes sign-up answer 503 |
| `GMAIL_APP_PASSWORD`                             | Google account, Security, App passwords: create a new one, set it with `supabase secrets set`, then delete the old app password in Google                             | Mail fails between the delete and the set, so set the new one first. If the account's password or two-step settings changed, all app passwords are revoked and this is the fix                                                                                                                                                                                                                                                                                      |
| `TURNSTILE_SECRET_KEY`                           | Cloudflare, Turnstile, the widget, Rotate secret key (the old one can stay valid for a short grace period: use it); `supabase secrets set TURNSTILE_SECRET_KEY=<new>` | While the old secret is refused a sign-up start answers 503 notConfigured. The site key does not change                                                                                                                                                                                                                                                                                                                                                             |
| Supabase publishable and secret API keys         | Dashboard, Project Settings, API Keys                                                                                                                                 | Not covered here: the publishable key is in the app build (redeploy), the secret key is only the platform's                                                                                                                                                                                                                                                                                                                                                         |

After any rotation run `scripts/production-gate.sh --after-apply` (or step 12's gate) and check that a sign-in
email and a sign-up reach their inbox.

## If something fails

| What you see | What to do |
|---|---|
| `db push` fails halfway | do not edit an applied migration; send the error to the maintainers. `supabase migration list --linked` shows which files were applied. The step-2 dump is the baseline |
| Hook or secret wrong, no email arrives | fix step 4 or 5, then ask the person to use "Forgot password" again |
| `admin` aborts with "No account matches" | run it again with `--create-user`, or ask the person to sign in once |
| `admin` aborts with "already exists" | an administrator exists; stop and find out who. Do not remove roles by hand |
| `chapters` aborts on the file | the message names the entry and field, never the value; fix the file and run the dry run again |
| An apply aborts with a database code | send the code; nothing is retried automatically. `admin`, `chapters` and the imports are safe to run again |

## Not covered here

Backups on the paid plan. Add them when the owner has decided. The member app's Vercel project, domain and
DNS are in "The member app goes live at my.demolay.bg"; the website's in "The public website goes live (M5)".

## Decisions pending

- Whether `supabase/.remote-applied` is committed after the first apply, and the `--include-all` rule with its
  rehearsal on a restored dump: per DECISIONS 2026-12-23 "Production goes live after M2d".
- The SMS provider for production, and the day SMS is turned on ("Turning SMS on later"). Until then members
  confirm with the email code only (DECISIONS 2026-12-23).
