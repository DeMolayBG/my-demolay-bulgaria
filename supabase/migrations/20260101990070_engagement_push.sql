-- M2j.1: phone notifications. A member registers and removes the own devices; the push-send edge function claims due
-- rows (with the device keys and the reader's language, which service_role cannot read itself) and reports each outcome.
-- A device is deleted after a 404 or 410 from the push service or after 3 failures in a row.

-- Registers this device for the caller. An endpoint already known (the browser re-subscribed, or the device changed
-- hands) is taken over by the caller with the new keys.
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000
     or coalesce(char_length(p_p256dh), 0) not between 1 and 200 or coalesce(char_length(p_auth), 0) not between 1 and 100 then
    perform internal.raise_validation('engagementDb.errors.pushEndpoint', pg_catalog.jsonb_build_object('endpoint', 'engagementDb.errors.pushEndpoint'));
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, pg_catalog.left(coalesce(p_user_agent, ''), 200))
  on conflict (endpoint) do update
     set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent,
         failures = 0, created_at = case when public.push_subscriptions.user_id = excluded.user_id
                                         then public.push_subscriptions.created_at else internal.now() end
  returning id into v_id;
  return pg_catalog.jsonb_build_object('id', v_id,
    'devices', (select count(*)::int from public.push_subscriptions s where s.user_id = v_uid));
end $$;

-- Removes this device of the caller (a device of someone else is left alone). Idempotent.
create function public.push_unsubscribe(p_endpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_n int;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  delete from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = v_uid;
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('removed', v_n > 0,
    'devices', (select count(*)::int from public.push_subscriptions s where s.user_id = v_uid));
end $$;

-- Whether this device is registered for the caller, and how many devices the caller has.
create function public.push_status(p_endpoint text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  return pg_catalog.jsonb_build_object(
    'subscribed', p_endpoint is not null
                  and exists (select 1 from public.push_subscriptions s where s.endpoint = p_endpoint and s.user_id = v_uid),
    'devices', (select count(*)::int from public.push_subscriptions s where s.user_id = v_uid));
end $$;

-- A test notification to the caller's own devices (the button in the notification settings).
create function public.push_test() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_n int;
begin
  if v_uid is null then
    perform internal.raise_unauthorized();
  end if;
  if not app.is_active() then
    perform internal.raise_forbidden('dbCore.errors.forbidden', 'account_inactive');
  end if;
  -- at most one pending test per device
  delete from public.push_outbox o where o.user_id = v_uid and o.title_key = 'push.titles.test' and o.state = 'pending';
  v_n := internal.push_enqueue(v_uid, 'account', 'push.titles.test', '{"to":"/profile"}'::jsonb);
  return pg_catalog.jsonb_build_object('queued', v_n);
end $$;

-- Due rows with the device keys and the reader's language. The same lease and skip-locked claim as outbox_claim.
create function public.push_claim(p_limit int default 50, p_worker text default 'worker', p_lease_seconds int default 120)
returns table (id uuid, endpoint text, p256dh text, auth text, title_key text, link text, language text, attempts int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_now timestamptz := internal.now();
begin
  -- a row whose worker was lost during its fifth attempt fails instead of being sent for ever
  update public.push_outbox o
     set state = 'failed', last_error = coalesce(o.last_error, 'worker_lost'), locked_by = null, locked_until = null
   where o.state = 'pending' and o.attempts >= 5 and (o.locked_until is null or o.locked_until < v_now);
  return query
  with due as (
    select o.id from public.push_outbox o
     where o.state = 'pending' and o.next_attempt_at <= v_now and (o.locked_until is null or o.locked_until < v_now)
     order by o.created_at, o.id
     limit greatest(coalesce(p_limit, 50), 0)
     for update of o skip locked
  ), claimed as (
    update public.push_outbox o
       set locked_by = p_worker,
           locked_until = v_now + pg_catalog.make_interval(secs => greatest(coalesce(p_lease_seconds, 120), 0)),
           attempts = o.attempts + 1
      from due d
     where o.id = d.id
    returning o.id, o.subscription_id, o.user_id, o.title_key, o.link, o.attempts, o.created_at
  )
  select c.id, s.endpoint, s.p256dh, s.auth, c.title_key, c.link, internal.member_language(c.user_id), c.attempts
    from claimed c join public.push_subscriptions s on s.id = c.subscription_id
   order by c.created_at, c.id;
end $$;

-- The outcome of one send: 'sent', 'gone' (404 or 410: the device is deleted), 'transient' (retried after 1, 5, 15 and
-- 60 minutes; a device failing 3 times in a row is deleted), 'permanent'.
create function public.push_complete(p_id uuid, p_outcome text, p_error text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := internal.now();
  v_delays constant int[] := array[1, 5, 15, 60];
  o public.push_outbox%rowtype;
  v_failures int;
begin
  if p_outcome is null or p_outcome not in ('sent', 'gone', 'transient', 'permanent') then
    perform internal.raise_validation('dbCore.errors.invalidInput', '{"field":"p_outcome"}');
  end if;
  select * into o from public.push_outbox x where x.id = p_id and x.state = 'pending' for update;
  if not found then
    return pg_catalog.jsonb_build_object('updated', false, 'deviceRemoved', false);
  end if;
  if p_outcome = 'sent' then
    update public.push_outbox x set state = 'sent', sent_at = v_now, last_error = null, locked_by = null, locked_until = null
     where x.id = p_id;
    update public.push_subscriptions s set last_ok_at = v_now, failures = 0 where s.id = o.subscription_id;
    return pg_catalog.jsonb_build_object('updated', true, 'deviceRemoved', false);
  end if;
  if p_outcome = 'gone' then
    -- the device's queued rows go with it (on delete cascade)
    delete from public.push_subscriptions s where s.id = o.subscription_id;
    return pg_catalog.jsonb_build_object('updated', true, 'deviceRemoved', true);
  end if;
  update public.push_subscriptions s set failures = s.failures + 1 where s.id = o.subscription_id
  returning s.failures into v_failures;
  if v_failures >= 3 then
    delete from public.push_subscriptions s where s.id = o.subscription_id;
    return pg_catalog.jsonb_build_object('updated', true, 'deviceRemoved', true);
  end if;
  update public.push_outbox x
     set state = case when p_outcome = 'permanent' or x.attempts >= 5 then 'failed' else 'pending' end,
         last_error = pg_catalog.left(p_error, 80),
         next_attempt_at = v_now + pg_catalog.make_interval(mins => v_delays[least(greatest(x.attempts, 1), 4)]),
         locked_by = null, locked_until = null
   where x.id = p_id;
  return pg_catalog.jsonb_build_object('updated', true, 'deviceRemoved', false);
end $$;

-- Sent and failed rows older than 30 days are removed (the scheduler's cleanup).
create function public.push_purge(p_older_than interval default '30 days') returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  delete from public.push_outbox o where o.state in ('sent', 'failed', 'skipped') and o.created_at < internal.now() - p_older_than;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
