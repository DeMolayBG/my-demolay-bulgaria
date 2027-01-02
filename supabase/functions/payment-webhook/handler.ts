/**
 * `POST payment-webhook` (Stripe, no JWT; M2f.5). The raw body is verified against the
 * `Stripe-Signature` header (HMAC-SHA256 over `<t>.<body>`, constant-time compare, five minutes'
 * tolerance) before anything in it is read. A paid checkout, an expired one and a refund go to
 * `service_dues_provider_event`, which is idempotent on the event id and compares the amount and
 * the currency with the session SQL prepared (metadata is never trusted). Answers: 200 for an
 * applied, ignored, rejected or replayed event and while payments are disabled; 400 for a bad
 * signature; 5xx only when the database fails, so Stripe retries. Logs carry the event id and the
 * outcome, never the body.
 *
 * Donations (owner, 2026-12-29) share the endpoint. A checkout event goes to
 * `service_donation_provider_event` first, which answers `not_donation` without writing anything when
 * the session is not a donation session; the dues then take it. Invoice and subscription events are
 * monthly donations only. A refund stays with the dues (recorded and alerted, handled by hand).
 */
import { z } from 'zod';

import type { PaymentWebhookResponse } from '../../contracts/functions.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import type { PaymentProvider, ProviderEvent } from '../_shared/core/providers/payments.ts';
import { callRpc, type RpcClient } from '../_shared/core/signupCounters.ts';
import { allowedOrigins, loadConfig, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';

/** Stripe's events are a few kilobytes; this leaves room and still bounds the read. */
export const WEBHOOK_BODY_LIMIT = 256 * 1024;

export interface WebhookDeps {
  service: () => RpcClient;
  provider: (config: Config) => PaymentProvider;
  now?: () => number;
  write?: (line: string) => void;
}

const outcomeSchema = z.looseObject({
  state: z.enum(['applied', 'ignored', 'rejected']),
  reason: z.string().nullable().optional(),
});
const donationOutcomeSchema = z.looseObject({
  state: z.enum(['applied', 'ignored', 'rejected', 'not_donation']),
  reason: z.string().nullable().optional(),
  /** A provider subscription of a monthly session that no monthly donation records: stop it. */
  cancelSubscription: z.boolean().optional(),
});

/** The provider subscription an event carries, if any. */
function eventSubscription(event: LedgerEvent): string | null {
  return event.kind === 'payment' || event.kind === 'invoice_paid' ? event.subscriptionId : null;
}

type LedgerEvent = Exclude<ProviderEvent, { kind: 'ignored' }>;

/** The arguments of `service_donation_provider_event`, or null for an event donations never take (a refund). */
export function donationEventArgs(event: LedgerEvent): Record<string, unknown> | null {
  const base = { p_event_id: event.eventId, p_type: event.type };
  switch (event.kind) {
    case 'payment':
      return {
        ...base,
        p_provider_session_id: event.providerSessionId,
        p_provider_subscription_id: event.subscriptionId,
        p_session_hint: null,
        p_amount_cents: event.amountCents,
        p_currency: event.currency,
        p_provider_ref: event.providerRef,
      };
    case 'expired':
      return {
        ...base,
        p_provider_session_id: event.providerSessionId,
        p_provider_subscription_id: null,
        p_session_hint: null,
        p_amount_cents: null,
        p_currency: null,
        p_provider_ref: null,
      };
    case 'invoice_paid':
      return {
        ...base,
        p_provider_session_id: null,
        p_provider_subscription_id: event.subscriptionId,
        p_session_hint: event.sessionHint,
        p_amount_cents: event.amountCents,
        p_currency: event.currency,
        p_provider_ref: event.invoiceId,
      };
    case 'subscription_ended':
      return {
        ...base,
        p_provider_session_id: null,
        p_provider_subscription_id: event.subscriptionId,
        p_session_hint: null,
        p_amount_cents: null,
        p_currency: null,
        p_provider_ref: null,
      };
    case 'refund':
      return null;
  }
}

/** The arguments of `service_dues_provider_event` for an event the ledger cares about. */
export function providerEventArgs(
  event: Extract<ProviderEvent, { kind: 'payment' | 'expired' | 'refund' }>,
): Record<string, unknown> {
  switch (event.kind) {
    case 'payment':
      return {
        p_event_id: event.eventId,
        p_type: event.type,
        p_provider_session_id: event.providerSessionId,
        p_amount_cents: event.amountCents,
        p_currency: event.currency,
        p_provider_ref: event.providerRef,
      };
    case 'expired':
      return {
        p_event_id: event.eventId,
        p_type: event.type,
        p_provider_session_id: event.providerSessionId,
        p_amount_cents: null,
        p_currency: null,
        p_provider_ref: null,
      };
    case 'refund':
      // Refunds are handled by hand (Phase 2): SQL records it and alerts the National Treasurer.
      return {
        p_event_id: event.eventId,
        p_type: event.type,
        p_provider_session_id: null,
        p_amount_cents: event.amountCents,
        p_currency: event.currency,
        p_provider_ref: event.providerRef,
      };
  }
}

const received = (): PaymentWebhookResponse => ({ received: true });

export function paymentWebhookHandler(env: Env, deps: WebhookDeps) {
  const now = deps.now ?? Date.now;
  return handle(
    {
      name: 'payment-webhook',
      methods: ['POST'],
      origins: allowedOrigins(env),
      bodyLimit: WEBHOOK_BODY_LIMIT,
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, rawBody, log }) => {
      let config: Config;
      let provider: PaymentProvider;
      try {
        config = loadConfig(env);
        provider = deps.provider(config);
      } catch {
        // 503: Stripe keeps the event and retries once the configuration is fixed.
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      if (!provider.enabled) {
        log.info('payment_event', { outcome: 'disabled' });
        return received();
      }

      const verdict = await provider.verifyWebhook(rawBody, req.headers, now());
      if (!verdict.ok) {
        log.warn('payment_event_refused', { reason: verdict.reason });
        return Response.json({ received: false } satisfies PaymentWebhookResponse, {
          status: 400,
        });
      }
      const event = verdict.event;
      if (event.kind === 'ignored') {
        log.info('payment_event', {
          eventId: event.eventId,
          type: event.type,
          outcome: 'ignored',
          reason: event.reason,
        });
        return received();
      }

      const service = deps.service();
      const unexpected = () => {
        log.error('payment_event_unexpected', { eventId: event.eventId });
        return new EdgeError('edgeErrors.errors.serverError', 500);
      };
      let outcome: { state: string; reason?: string | null } | null = null;
      const donationArgs = donationEventArgs(event);
      if (donationArgs) {
        const donation = donationOutcomeSchema.safeParse(
          await callRpc(service, 'service_donation_provider_event', donationArgs),
        );
        if (!donation.success) throw unexpected();
        if (donation.data.state !== 'not_donation') outcome = donation.data;
        const orphan = donation.data.cancelSubscription ? eventSubscription(event) : null;
        if (orphan) {
          // SQL has recorded the rejection (audited, with the amount), so a failure here is logged and not
          // retried through the provider: a retried event would only be a replay.
          try {
            await provider.cancelSubscription(orphan);
            log.info('donation_subscription_stopped', { eventId: event.eventId });
          } catch {
            log.error('donation_subscription_stop_failed', { eventId: event.eventId });
          }
        }
      }
      if (!outcome) {
        // the donation function answers every invoice and subscription event itself
        if (event.kind === 'invoice_paid' || event.kind === 'subscription_ended')
          throw unexpected();
        const dues = outcomeSchema.safeParse(
          await callRpc(service, 'service_dues_provider_event', providerEventArgs(event)),
        );
        if (!dues.success) throw unexpected();
        outcome = dues.data;
      }
      log.info('payment_event', {
        eventId: event.eventId,
        type: event.type,
        outcome: outcome.state,
        reason: outcome.reason ?? null,
      });
      return received();
    },
  );
}
