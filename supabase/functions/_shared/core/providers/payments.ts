/**
 * The card payment provider (M2f.5). `disabled` is the default until the Foundation's Stripe
 * account exists; `sink` serves local stacks and tests (a local page, and webhooks signed with the
 * test secret in Stripe's format) and is refused in production; `stripe` is the real one. The
 * amount always comes from SQL (`dues_checkout_prepare`); a provider never decides it.
 */
import type { Config } from '../config.ts';
import { EdgeError } from '../errors.ts';
import type { HttpDeps } from './http.ts';
import { parseStripeEvent, stripePaymentProvider, verifyStripeSignature } from './stripe.ts';

export type PaymentProviderName = 'disabled' | 'sink' | 'stripe';

export interface CheckoutInput {
  /** Our session (`dues_provider_sessions.id`); Stripe's `client_reference_id`. */
  sessionId: string;
  /** Whole cents, computed in SQL. */
  amountCents: number;
  currency: 'EUR';
  /** The bank-style reference of the session (`DM-<DeM ID>-<YYYY-MM>` or `-OLD`), or `DM-DON` for a donation. */
  reference: string;
  /**
   * `payment` (default): one charge. `subscription`: the amount every month until it is cancelled (a monthly
   * donation); each month arrives as an `invoice.paid` event.
   */
  mode?: 'payment' | 'subscription';
  /** The line item's name on the hosted page; no personal data. */
  description: string;
  successUrl: string;
  cancelUrl: string;
  /** Unix seconds; Stripe accepts 30 minutes to 24 hours from now. */
  expiresAt?: number;
  locale?: 'bg' | 'en';
}

export interface CheckoutResult {
  url: string;
  providerSessionId: string;
}

/** What a verified webhook says, reduced to what `service_dues_provider_event` takes. */
export type ProviderEvent =
  | {
      kind: 'payment';
      eventId: string;
      type: string;
      providerSessionId: string;
      /** Null when the event carries none: SQL then rejects it as a mismatch. */
      amountCents: number | null;
      currency: string | null;
      providerRef: string | null;
      /** The subscription a checkout in subscription mode started (a monthly donation); null otherwise. */
      subscriptionId: string | null;
    }
  | { kind: 'expired'; eventId: string; type: string; providerSessionId: string }
  /** One paid month of a subscription (a monthly donation; the first month too). */
  | {
      kind: 'invoice_paid';
      eventId: string;
      type: string;
      /** The invoice: the key that keeps a month from being paid twice. */
      invoiceId: string;
      subscriptionId: string | null;
      /** Our session id from the subscription's metadata: finds the donation when this comes before the checkout event. */
      sessionHint: string | null;
      amountCents: number | null;
      currency: string | null;
    }
  /** The subscription ended at the provider (cancelled by us, or by the provider after failed payments). */
  | { kind: 'subscription_ended'; eventId: string; type: string; subscriptionId: string }
  | {
      kind: 'refund';
      eventId: string;
      type: string;
      amountCents: number | null;
      currency: string | null;
      providerRef: string | null;
    }
  /** Verified, but nothing for the ledger (another event type, or a checkout not paid yet). */
  | { kind: 'ignored'; eventId: string; type: string; reason: 'unhandled_type' | 'not_paid' };

export type WebhookVerdict =
  | { ok: true; event: ProviderEvent }
  | {
      ok: false;
      reason: 'missing_header' | 'stale' | 'bad_signature' | 'bad_payload' | 'disabled';
    };

export interface HeaderBag {
  get(name: string): string | null;
}

export interface PaymentProvider {
  name: PaymentProviderName;
  /** False only for `disabled`: no card button, and the functions refuse. */
  enabled: boolean;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** Verifies the raw body against the signature header, then parses it. */
  verifyWebhook(rawBody: string, headers: HeaderBag, nowMs: number): Promise<WebhookVerdict>;
  /** Stops a subscription (a monthly donation) at once; no later month is charged. */
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
}

/** The answer of every refusal while payments are off (409, as the mock repository answers). */
export const providerDisabled = (): EdgeError => new EdgeError('dues.errors.providerDisabled', 409);

export function disabledPaymentProvider(): PaymentProvider {
  return {
    name: 'disabled',
    enabled: false,
    createCheckout: () => Promise.reject(providerDisabled()),
    verifyWebhook: () => Promise.resolve({ ok: false, reason: 'disabled' }),
    cancelSubscription: () => Promise.reject(providerDisabled()),
  };
}

/** The provider session id the sink gives a session: stable, so a retry attaches the same one. */
export function sinkProviderSessionId(sessionId: string): string {
  return `cs_sink_${sessionId.replace(/-/g, '')}`;
}

/**
 * Development and tests only. The "hosted page" is the app's own return page (the success URL), and
 * a payment is completed by posting a Stripe-shaped event signed with the webhook secret
 * (`sinkCheckoutEvent` and `signStripePayload`).
 */
export function sinkPaymentProvider(config: { webhookSecret: string }): PaymentProvider {
  return {
    name: 'sink',
    enabled: true,
    createCheckout: (input) =>
      Promise.resolve({
        url: input.successUrl,
        providerSessionId: sinkProviderSessionId(input.sessionId),
      }),
    async verifyWebhook(rawBody, headers, nowMs) {
      const signature = await verifyStripeSignature({
        secret: config.webhookSecret,
        header: headers.get('stripe-signature'),
        body: rawBody,
        nowMs,
      });
      if (!signature.ok) return signature;
      const event = parseStripeEvent(rawBody);
      return event ? { ok: true, event } : { ok: false, reason: 'bad_payload' };
    },
    // the sink has no subscriptions to stop: the app's own record is what changes
    cancelSubscription: () => Promise.resolve(),
  };
}

/** A Stripe-shaped `checkout.session.completed` body for the sink (tests and local flows). */
export function sinkCheckoutEvent(input: {
  eventId: string;
  providerSessionId: string;
  amountCents: number;
  currency?: string;
  type?: string;
  paymentStatus?: string;
  /** A subscription-mode checkout (a monthly donation): the subscription it started. */
  subscriptionId?: string;
}): string {
  return JSON.stringify({
    id: input.eventId,
    object: 'event',
    type: input.type ?? 'checkout.session.completed',
    data: {
      object: {
        id: input.providerSessionId,
        object: 'checkout.session',
        amount_total: input.amountCents,
        currency: (input.currency ?? 'eur').toLowerCase(),
        payment_status: input.paymentStatus ?? 'paid',
        ...(input.subscriptionId
          ? { mode: 'subscription', subscription: input.subscriptionId, payment_intent: null }
          : { mode: 'payment', payment_intent: `pi_sink_${input.eventId}`.slice(0, 255) }),
      },
    },
  });
}

const LIVE_KEY = /^(sk|rk)_live_/;

/** A Stripe-shaped `invoice.paid` body for the sink (one month of a monthly donation). */
export function sinkInvoicePaidEvent(input: {
  eventId: string;
  invoiceId: string;
  subscriptionId: string;
  amountCents: number;
  sessionId?: string;
}): string {
  return JSON.stringify({
    id: input.eventId,
    object: 'event',
    type: 'invoice.paid',
    data: {
      object: {
        id: input.invoiceId,
        object: 'invoice',
        amount_paid: input.amountCents,
        currency: 'eur',
        parent: {
          type: 'subscription_details',
          subscription_details: {
            subscription: input.subscriptionId,
            metadata: input.sessionId ? { sessionId: input.sessionId } : {},
          },
        },
      },
    },
  });
}

/** Chooses the provider the configuration names; throws on a configuration that must not run. */
export function createPaymentProvider(config: Config, deps: HttpDeps): PaymentProvider {
  const production = config.DM_ENV === 'production';
  switch (config.PAYMENTS_PROVIDER) {
    case 'disabled':
      return disabledPaymentProvider();
    case 'sink':
      if (production) throw new Error('a sink payments provider is refused in production');
      if (!config.STRIPE_WEBHOOK_SECRET) {
        throw new Error('missing configuration: STRIPE_WEBHOOK_SECRET');
      }
      return sinkPaymentProvider({ webhookSecret: config.STRIPE_WEBHOOK_SECRET });
    case 'stripe': {
      const missing = [
        config.STRIPE_SECRET_KEY ? '' : 'STRIPE_SECRET_KEY',
        config.STRIPE_WEBHOOK_SECRET ? '' : 'STRIPE_WEBHOOK_SECRET',
      ].filter(Boolean);
      if (missing.length > 0) throw new Error(`missing configuration: ${missing.join(', ')}`);
      // Staging and local stacks take test keys only, so no real card is ever charged there.
      if (!production && LIVE_KEY.test(config.STRIPE_SECRET_KEY as string)) {
        throw new Error('a live Stripe key is refused outside production');
      }
      return stripePaymentProvider(
        {
          secretKey: config.STRIPE_SECRET_KEY as string,
          webhookSecret: config.STRIPE_WEBHOOK_SECRET as string,
        },
        deps,
      );
    }
  }
}
