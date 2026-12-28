-- M2j.1: grants. The member functions are executable by signed-in users only; the scheduler's and push-send's
-- functions by service_role only; the internal helpers by nobody but definer code. Replaced functions (create or
-- replace) keep their grants; rsvp_set was dropped and created again, so it is granted here.
revoke all on function
  public.important_cap_left(text, uuid[]),
  public.post_set_engagement(uuid, boolean, boolean, int, uuid),
  public.post_ack(uuid),
  public.post_ack_status(uuid),
  public.post_ack_export(uuid, uuid),
  public.my_pending_acks(),
  public.poll_get(text, uuid),
  public.poll_save(text, uuid, jsonb, uuid),
  public.poll_close(uuid, uuid),
  public.poll_vote(uuid, uuid[]),
  public.poll_results(uuid),
  public.rsvp_set(uuid, text, int),
  public.set_event_guests(uuid, int, uuid),
  public.push_subscribe(text, text, text, text),
  public.push_unsubscribe(text),
  public.push_status(text),
  public.push_test()
  from public, anon;
grant execute on function
  public.important_cap_left(text, uuid[]),
  public.post_set_engagement(uuid, boolean, boolean, int, uuid),
  public.post_ack(uuid),
  public.post_ack_status(uuid),
  public.post_ack_export(uuid, uuid),
  public.my_pending_acks(),
  public.poll_get(text, uuid),
  public.poll_save(text, uuid, jsonb, uuid),
  public.poll_close(uuid, uuid),
  public.poll_vote(uuid, uuid[]),
  public.poll_results(uuid),
  public.rsvp_set(uuid, text, int),
  public.set_event_guests(uuid, int, uuid),
  public.push_subscribe(text, text, text, text),
  public.push_unsubscribe(text),
  public.push_status(text),
  public.push_test()
  to authenticated;

revoke all on function
  public.service_ack_reminders(),
  public.push_claim(int, text, int),
  public.push_complete(uuid, text, text),
  public.push_purge(interval)
  from public, anon, authenticated;
grant execute on function
  public.service_ack_reminders(),
  public.push_claim(int, text, int),
  public.push_complete(uuid, text, text),
  public.push_purge(interval)
  to service_role;

revoke all on function
  internal.important_left(text, uuid[], uuid),
  internal.important_cap_check(text, uuid[], uuid),
  internal.post_ack_audience(uuid),
  internal.post_ack_lists(uuid),
  internal.poll_rights(uuid, uuid, uuid),
  internal.poll_json(uuid),
  internal.events_capacity_floor()
  from public, anon, authenticated;
