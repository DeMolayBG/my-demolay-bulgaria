/**
 * The service client of the calendar import: the one of the past-events import (service role from the environment only,
 * error codes without messages, the actor resolved by e-mail).
 */
export {
  createEventsClient as createCalendarClient,
  projectRef,
  readServiceEnv,
  type EventsClient as CalendarClient,
} from '../events-import/client.ts';
