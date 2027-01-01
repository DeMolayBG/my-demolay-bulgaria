import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { repositories } from '@/data/registry';
import type { EventPublicState } from '@/data/repositories/eventRepository';
import { idempotent } from '@/data/requestId';
import type {
  AttendanceEntry,
  AttendanceInput,
  EventCreateInput,
  EventImageInput,
  EventInput,
  EventListQuery,
  EventPromptList,
  EventView,
  ID,
  LocalizedText,
  ObligatoryDayEvent,
  ObligatoryDayGuide,
  ObligatoryDayGuideInput,
  ObligatoryDayId,
  ObligatoryDayIdea,
  ObligatoryIdeaDecision,
  Participant,
  ParticipantTotals,
  ParticipantVisibility,
  RSVP,
  RsvpStatus,
} from '@/domain';

import { queryKeys } from './queryKeys';
import { invalidateDomains, type QueryOptions } from './utils';

export type { EventPublicState };

/** Events list. Key: events.list(query) */
export function useEvents(query: EventListQuery = {}, options?: QueryOptions<EventView[]>) {
  return useQuery({
    queryKey: queryKeys.events.list(query),
    queryFn: () => repositories.events.list(query),
    placeholderData: (previous) => previous,
    ...options,
  });
}

/** One event (incl. myRsvp + totals). Key: events.detail(eventId) */
export function useEvent(eventId: ID | null | undefined, options?: QueryOptions<EventView>) {
  return useQuery({
    ...options,
    queryKey: queryKeys.events.detail(eventId ?? ''),
    queryFn: () => repositories.events.get(eventId ?? ''),
    enabled: !!eventId && (options?.enabled ?? true),
  });
}

/** The subject's RSVP. Key: events.myRsvp(eventId) */
export function useMyRsvp(eventId: ID | null | undefined, options?: QueryOptions<RSVP | null>) {
  return useQuery({
    ...options,
    queryKey: queryKeys.events.myRsvp(eventId ?? ''),
    queryFn: () => repositories.events.myRsvp(eventId ?? ''),
    enabled: !!eventId && (options?.enabled ?? true),
  });
}

/** Participant list — pass `enabled: canViewParticipants(...)`. Key: events.participants(eventId) */
export function useParticipants(
  eventId: ID | null | undefined,
  options?: QueryOptions<Participant[]>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.events.participants(eventId ?? ''),
    queryFn: () => repositories.events.listParticipants(eventId ?? ''),
    enabled: !!eventId && (options?.enabled ?? true),
  });
}

/** Going / maybe / not going totals. Key: events.totals(eventId) */
export function useParticipantTotals(
  eventId: ID | null | undefined,
  options?: QueryOptions<ParticipantTotals>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.events.totals(eventId ?? ''),
    queryFn: () => repositories.events.participantTotals(eventId ?? ''),
    enabled: !!eventId && (options?.enabled ?? true),
  });
}

/** Attendance sheet — pass `enabled: canViewAttendance(...)`. Key: events.attendance(eventId) */
export function useAttendance(
  eventId: ID | null | undefined,
  options?: QueryOptions<AttendanceEntry[]>,
) {
  return useQuery({
    ...options,
    queryKey: queryKeys.events.attendance(eventId ?? ''),
    queryFn: () => repositories.events.listAttendance(eventId ?? ''),
    enabled: !!eventId && (options?.enabled ?? true),
  });
}

/** Obligatory-day events of a Sofia calendar year. Key: events.obligatoryDayEvents(year) */
export function useObligatoryDayEvents(year: number, options?: QueryOptions<ObligatoryDayEvent[]>) {
  return useQuery({
    queryKey: queryKeys.events.obligatoryDayEvents(year),
    queryFn: () => repositories.events.obligatoryDayEvents(year),
    ...options,
  });
}

/** The guidance of the seven obligatory days. Key: events.obligatoryDayGuides() */
export function useObligatoryDayGuides(options?: QueryOptions<ObligatoryDayGuide[]>) {
  return useQuery({
    queryKey: queryKeys.events.obligatoryDayGuides(),
    queryFn: () => repositories.events.obligatoryDayGuides(),
    ...options,
  });
}

/** An editor (`obligatory_day.manage`) replaces one day's guidance. */
export function useSetObligatoryDayGuide() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: { day: ObligatoryDayId; input: ObligatoryDayGuideInput }) =>
      idempotent(() => repositories.events.setObligatoryDayGuide(vars.day, vars.input)),
    onSuccess: (guides) => {
      client.setQueryData(queryKeys.events.obligatoryDayGuides(), guides);
      void invalidateDomains(client, ['audit']);
    },
  });
}

/** The caller's own idea proposals. Key: events.obligatoryDayIdeasMine() */
export function useMyObligatoryDayIdeas(options?: QueryOptions<ObligatoryDayIdea[]>) {
  return useQuery({
    queryKey: queryKeys.events.obligatoryDayIdeasMine(),
    queryFn: () => repositories.events.myObligatoryDayIdeas(),
    ...options,
  });
}

/** Editors: the pending proposals. Key: events.obligatoryDayIdeaQueue() */
export function useObligatoryDayIdeaQueue(options?: QueryOptions<ObligatoryDayIdea[]>) {
  return useQuery({
    queryKey: queryKeys.events.obligatoryDayIdeaQueue(),
    queryFn: () => repositories.events.obligatoryDayIdeaQueue(),
    ...options,
  });
}

/** Any active person proposes an idea for a day. */
export function useProposeObligatoryDayIdea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: { day: ObligatoryDayId; body: string }) =>
      idempotent(() => repositories.events.proposeObligatoryDayIdea(vars.day, vars.body)),
    onSuccess: (mine) => {
      client.setQueryData(queryKeys.events.obligatoryDayIdeasMine(), mine);
      void client.invalidateQueries({ queryKey: queryKeys.events.obligatoryDayIdeaQueue() });
    },
  });
}

/** An editor approves or rejects a proposal; an approval changes the guidance. */
export function useDecideObligatoryDayIdea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; decision: ObligatoryIdeaDecision }) =>
      idempotent(() => repositories.events.decideObligatoryDayIdea(vars.id, vars.decision)),
    onSuccess: (queue) => {
      client.setQueryData(queryKeys.events.obligatoryDayIdeaQueue(), queue);
      void client.invalidateQueries({ queryKey: queryKeys.events.obligatoryDayGuides() });
      void client.invalidateQueries({ queryKey: queryKeys.events.obligatoryDayIdeasMine() });
      void invalidateDomains(client, ['audit', 'notifications']);
    },
  });
}

/** How often the home card asks again while the tab is visible (the placeholders another officer may have filled in). */
export const EVENT_PROMPTS_REFETCH_MS = 60_000;

/**
 * The placeholder events the caller may complete (M2i): the home card and `/events/fill`. Read on load and every 60
 * seconds while the tab is visible; an empty list for everyone without the permission. Key: events.prompts()
 */
export function useEventPrompts(options?: QueryOptions<EventPromptList>) {
  return useQuery({
    queryKey: queryKeys.events.prompts(),
    queryFn: () => repositories.events.myEventPrompts(),
    refetchInterval: EVENT_PROMPTS_REFETCH_MS,
    refetchIntervalInBackground: false,
    ...options,
  });
}

function onEventChanged(client: QueryClient, event: EventView): Promise<void> {
  client.setQueryData(queryKeys.events.detail(event.id), event);
  return invalidateDomains(client, [
    'events',
    'notifications',
    'audit',
    'translations',
    'chapters',
  ]);
}

function useEventCommand<V>(fn: (variables: V) => Promise<EventView>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: (event) => onEventChanged(client, event) });
}

export const useCreateEvent = () =>
  useEventCommand((input: EventCreateInput) => idempotent(() => repositories.events.create(input)));
export const useUpdateEvent = () =>
  useEventCommand(({ eventId, input }: { eventId: ID; input: EventInput }) =>
    idempotent(() => repositories.events.update(eventId, input)),
  );
export const useAddEvent = () =>
  useEventCommand((input: EventInput) => idempotent(() => repositories.events.addEvent(input)));
export const useFillEventDetails = () =>
  useEventCommand(
    ({ eventId, input, revision }: { eventId: ID; input: EventInput; revision: number }) =>
      idempotent(() => repositories.events.fillEventDetails(eventId, input, revision)),
  );
export const useDismissPlaceholder = () =>
  useEventCommand(
    ({ eventId, reason, revision }: { eventId: ID; reason: string; revision: number }) =>
      idempotent(() => repositories.events.dismissPlaceholder(eventId, reason, revision)),
  );
export const usePublishEvent = () =>
  useEventCommand((eventId: ID) => idempotent(() => repositories.events.publish(eventId)));
export const useCancelEvent = () =>
  useEventCommand(({ eventId, reason }: { eventId: ID; reason: string }) =>
    idempotent(() => repositories.events.cancel(eventId, reason)),
  );
export const useSetEventImage = () =>
  useEventCommand(({ eventId, image }: { eventId: ID; image: EventImageInput | null }) =>
    idempotent(() => repositories.events.setImage(eventId, image)),
  );
export const useSetParticipantVisibility = () =>
  useEventCommand(({ eventId, visibility }: { eventId: ID; visibility: ParticipantVisibility }) =>
    idempotent(() => repositories.events.setParticipantVisibility(eventId, visibility)),
  );
export const useSetEventCapacity = () =>
  useEventCommand(({ eventId, capacity }: { eventId: ID; capacity: number | null }) =>
    idempotent(() => repositories.events.setCapacity(eventId, capacity)),
  );
/** The most guests one member may bring (M2j). Audited. */
export const useSetGuestsAllowed = () =>
  useEventCommand(({ eventId, guestsAllowed }: { eventId: ID; guestsAllowed: number }) =>
    idempotent(() => repositories.events.setGuestsAllowed(eventId, guestsAllowed)),
  );

/**
 * RSVP for the signed-in member. Optimistic: the cached event's `myRsvp` flips immediately and
 * rolls back on error (a `ConflictError` such as `eventFull`; the screen shows its message). Either
 * way the events are refetched afterwards, so the totals that another member just changed refresh
 * (logic bug 4). An RSVP is not an audited write and carries no request id.
 */
export function useRsvp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      eventId,
      status,
      guests = 0,
    }: {
      eventId: ID;
      status: RsvpStatus;
      guests?: number;
    }) => repositories.events.rsvp(eventId, status, guests),
    onMutate: async ({ eventId, status, guests = 0 }) => {
      const key = queryKeys.events.detail(eventId);
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<EventView>(key);
      if (previous)
        client.setQueryData<EventView>(key, { ...previous, myRsvp: status, myGuests: guests });
      return { previous };
    },
    onError: (_error, { eventId }, context) => {
      if (context?.previous)
        client.setQueryData(queryKeys.events.detail(eventId), context.previous);
    },
    onSuccess: (event) => client.setQueryData(queryKeys.events.detail(event.id), event),
    onSettled: () => invalidateDomains(client, ['events', 'notifications']),
  });
}

/** Bulk attendance upsert. */
export function useRecordAttendance() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, records }: { eventId: ID; records: AttendanceInput[] }) =>
      idempotent(() => repositories.events.recordAttendance(eventId, records)),
    onSuccess: (entries, { eventId }) => {
      client.setQueryData(queryKeys.events.attendance(eventId), entries);
      return invalidateDomains(client, ['events', 'notifications', 'audit']);
    },
  });
}

export function useAddEventNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ eventId, body }: { eventId: ID; body: string }) =>
      idempotent(() => repositories.events.addNote(eventId, body)),
    onSuccess: (_note, { eventId }) => {
      void client.invalidateQueries({ queryKey: queryKeys.events.detail(eventId) });
      return invalidateDomains(client, ['audit']);
    },
  });
}

/** Resolves with mock .ics content; the UI turns it into a file download. */
export function useExportEventCalendar() {
  return useMutation({
    mutationFn: (eventId: ID) => repositories.events.exportCalendar(eventId),
  });
}

/** Whether the event is on the public website (M5.10). Key: events.publicSite(eventId) */
export function useEventPublicSite(eventId: ID, enabled = true) {
  return useQuery({
    queryKey: queryKeys.events.publicSite(eventId),
    queryFn: () => repositories.events.publicSiteState(eventId),
    enabled,
  });
}

export function useSetEventPublicSite(eventId: ID) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ on, city }: { on: boolean; city?: LocalizedText }) =>
      idempotent(() => repositories.events.setPublicSite(eventId, on, city)),
    onSuccess: (state) => {
      client.setQueryData(queryKeys.events.publicSite(eventId), state);
      return invalidateDomains(client, ['audit']);
    },
  });
}
