-- The parent invitation of a minor's claim (internal.minor_parent_invite, 20260101930080) is queued with to_email
-- and no user_id, because the parent has no account yet. outbox_claim read the address from member_private only,
-- so the row ended skipped / no_address and the parent was never mailed. 20260101930010 said the sender reads
-- to_email when user_id is null and clears the one-time link after sending; both are done here.
--
-- to_email is used for one template only: peopleDb.notifications.parentInvite in the account category. A row with
-- a user_id always takes member_private's address (never to_email), and a to_email-only row of any other template
-- is still skipped as no_address, so the column cannot become a way to mail arbitrary addresses.

create or replace function internal.outbox_to_email_key(p_key text, p_category text) returns boolean
language sql immutable set search_path = '' as $$
  select p_category = 'account' and p_key = 'peopleDb.notifications.parentInvite'
$$;
revoke all on function internal.outbox_to_email_key(text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- outbox_claim: copied from 20260101920020 (its last definition). Differences: the address of a row without a
-- user_id (see above), and such a row that fails here for a lost worker loses params.link as in outbox_complete.
-- Language stays internal.member_language, which gives bg for no member.
-- ---------------------------------------------------------------------------------------------
create or replace function public.outbox_claim(p_limit int default 20, p_worker text default 'worker', p_lease_seconds int default 120)
returns table (id uuid, user_id uuid, category text, key text, params jsonb, attempts int, email text, language text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_now timestamptz := internal.now();
begin
  return query
  with due as (
    select o.id,
           case
             when o.user_id is not null then nullif(pg_catalog.btrim(mp.email::text), '')
             when internal.outbox_to_email_key(o.key, o.category) then nullif(pg_catalog.btrim(o.to_email::text), '')
           end as email
      from public.email_outbox o
      left join public.member_private mp on mp.user_id = o.user_id
     where o.state = 'pending' and o.mode = 'immediate' and o.next_attempt_at <= v_now
       and (o.locked_until is null or o.locked_until < v_now)
     order by (o.category = 'account') desc, o.created_at, o.id
     limit greatest(coalesce(p_limit, 20), 0)
     for update of o skip locked
  ), skipped as (
    update public.email_outbox o
       set state = 'skipped', last_error = 'no_address', locked_by = null, locked_until = null
      from due d
     where o.id = d.id and d.email is null
  ), exhausted as (
    update public.email_outbox o
       set state = 'failed', last_error = coalesce(o.last_error, 'worker_lost'), locked_by = null, locked_until = null,
           params = case when o.user_id is null then o.params - 'link' else o.params end
      from due d
     where o.id = d.id and d.email is not null and o.attempts >= 5
  ), claimed as (
    update public.email_outbox o
       set locked_by = p_worker,
           locked_until = v_now + pg_catalog.make_interval(secs => greatest(coalesce(p_lease_seconds, 120), 0)),
           attempts = o.attempts + 1
      from due d
     where o.id = d.id and d.email is not null and o.attempts < 5
    returning o.id, o.user_id, o.category, o.key, o.params, o.attempts, d.email, o.created_at
  )
  select c.id, c.user_id, c.category, c.key, c.params, c.attempts, c.email, internal.member_language(c.user_id)
    from claimed c
   order by (c.category = 'account') desc, c.created_at, c.id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- outbox_complete: copied from 20260101920020 (its last definition). One difference: a row without a user_id
-- loses params.link once it ends (sent, failed or skipped), because that link holds the one-time invitation token.
-- A release or a transient failure that will be retried keeps it.
-- ---------------------------------------------------------------------------------------------
create or replace function public.outbox_complete(
  p_ids uuid[], p_outcome text, p_error text default null, p_provider_id text default null,
  p_retry_at timestamptz default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := internal.now();
  v_error text := pg_catalog.left(p_error, 80);
  v_delays constant int[] := array[1, 5, 15, 60];
  v_count int;
begin
  if p_outcome is null or p_outcome not in ('sent', 'transient', 'permanent', 'skipped', 'release') then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"field":"p_outcome"}');
  end if;

  update public.email_outbox o
     set state = case
           when p_outcome = 'sent' then 'sent'
           when p_outcome = 'permanent' then 'failed'
           when p_outcome = 'skipped' then 'skipped'
           when p_outcome = 'transient' and o.attempts >= 5 then 'failed'
           else 'pending'
         end,
         params = case
           when o.user_id is null
                and (p_outcome in ('sent', 'permanent', 'skipped') or (p_outcome = 'transient' and o.attempts >= 5))
             then o.params - 'link'
           else o.params
         end,
         sent_at = case when p_outcome = 'sent' then v_now else o.sent_at end,
         provider_id = case when p_outcome = 'sent' then p_provider_id else o.provider_id end,
         attempts = case when p_outcome = 'release' then greatest(o.attempts - 1, 0) else o.attempts end,
         next_attempt_at = case
           when p_outcome = 'release' then coalesce(p_retry_at, v_now + interval '5 minutes')
           when p_outcome = 'transient' and o.attempts < 5
             then v_now + pg_catalog.make_interval(mins => v_delays[greatest(o.attempts, 1)])
           else o.next_attempt_at
         end,
         last_error = case when p_outcome = 'sent' then null else v_error end,
         locked_by = null,
         locked_until = null
   where o.id = any (p_ids) and o.state = 'pending';
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.outbox_claim(int, text, int), public.outbox_complete(uuid[], text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.outbox_claim(int, text, int), public.outbox_complete(uuid[], text, text, text, timestamptz)
  to service_role;
