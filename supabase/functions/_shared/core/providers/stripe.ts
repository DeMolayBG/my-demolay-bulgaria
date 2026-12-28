/**
 * Stripe behind the payment provider interface (M2f.5): hosted Checkout over REST with `fetch` (no
 * SDK) and the `Stripe-Signature` check of its webhooks. Card data never reaches us: Stripe's page
 * takes the card, and we see ids, the amount and the currency only (R11).
 */
import { EdgeError } from '../errors.ts';
import { constantTimeEqual, hmacHex } from '../hmac.ts';
import type { HttpDeps } from './http.ts';
import type {
  CheckoutInput,
  CheckoutResult,
  HeaderBag,
  PaymentProvider,
  ProviderEvent,
  WebhookVerdict,
} from './payments.ts';

export const STRIPE_API = 'https://api.stripe.com/v1';
/** Stripe's own default: a signature older (or newer) than five minutes is refused. */
export const STRIPE_TOLERANCE_SECONDS = 300;

/** The hex HMAC-SHA256 of `<t>.<raw body>`, keyed with the whole signing secret (`whsec_…`) as text. */
export function stripeSignature(secret: string, timestamp: number, body: string): Promise<string> {
  return hmacHex(secret, `${timestamp}.${body}`);
}

/** A `Stripe-Signature` header for a body: for the sink and for tests, never for a real event. */
export async function signStripePayload(
  secret: string,
  body: string,
  nowMs: number,
): Promise<string> {
  const t = Math.floor(nowMs / 1000);
  return `t=${t},v1=${await stripeSignature(secret, t, body)}`;
}

export type SignatureResult =
  { ok: true } | { ok: false; reason: 'missing_header' | 'stale' | 'bad_signature' };

/** Checks `Stripe-Signature` (`t=…,v1=…[,v1=…]`): any `v1` may match, compared in constant time. */
export async function verifyStripeSignature(input: {
  secret: string;
  header: string | null;
  body: string;
  nowMs: number;
  toleranceSeconds?: number;
}): Promise<SignatureResult> {
  if (!input.header) return { ok: false, reason: 'missing_header' };
  let timestamp: number | undefined;
  const given: string[] = [];
  for (const part of input.header.split(',')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const name = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (name === 't' && timestamp === undefined && /^\d{1,12}$/.test(value))
      timestamp = Number(value);
    if (name === 'v1' && /^[0-9a-f]{64}$/i.test(value)) given.push(value.toLowerCase());
  }
  if (timestamp === undefined || given.length === 0) return { ok: false, reason: 'missing_header' };
  const tolerance = input.toleranceSeconds ?? STRIPE_TOLERANCE_SECONDS;
  if (!(Math.abs(input.nowMs / 1000 - timestamp) <= tolerance))
    return { ok: false, reason: 'stale' };
  const expected = await stripeSignature(input.secret, timestamp, input.body);
  let matched = false;
  // Every candidate is compared, so the time taken does not say which one matched.
  for (const value of given) if (constantTimeEqual(value, expected)) matched = true;
  return matched ? { ok: true } : { ok: false, reason: 'bad_signature' };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

const shortId = (value: unknown): string | null =>
  typeof value === 'string' && /^[\w-]{1,255}$/.test(value) ? value : null;

const cents = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

const uuidOf = (value: unknown): string | null =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
    ? value
    : null;

const currencyOf = (value: unknown): string | null =>
  typeof value === 'string' && /^[a-z]{3}$/i.test(value) ? value.toUpperCase() : null;

/**
 * The parts of a Stripe event the ledger uses; everything else is dropped. The amount is read from
 * the event only to compare it with the session's amount in SQL; metadata is never read.
 */
export function parseStripeEvent(raw: string): ProviderEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const event = record(json);
  const object = record(record(event?.data)?.object);
  const eventId = shortId(event?.id);
  const type = typeof event?.type === 'string' && event.type.length <= 100 ? event.type : null;
  if (!event || !object || !eventId || !type) return null;

  switch (type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const providerSessionId = shortId(object.id);
      if (!providerSessionId) return null;
      // A delayed method (a bank debit) completes unpaid; its async_payment_succeeded event pays.
      if (type === 'checkout.session.completed' && object.payment_status !== 'paid') {
        return { kind: 'ignored', eventId, type, reason: 'not_paid' };
      }
      return {
        kind: 'payment',
        eventId,
        type,
        providerSessionId,
        amountCents: cents(object.amount_total),
        currency: currencyOf(object.currency),
        providerRef: shortId(object.payment_intent),
        subscriptionId: object.mode === 'subscription' ? shortId(object.subscription) : null,
      };
    }
    case 'invoice.paid':
    case 'invoice.payment_succeeded': {
      const invoiceId = shortId(object.id);
      if (!invoiceId) return null;
      // API versions from 2025-03-31 carry the subscription under `parent.subscription_details`;
      // older ones carry `subscription` and `subscription_details` on the invoice itself.
      const details =
        record(record(object.parent)?.subscription_details) ?? record(object.subscription_details);
      const subscriptionId = shortId(details?.subscription) ?? shortId(object.subscription);
      // an invoice of no subscription is not a monthly donation
      if (!subscriptionId) return { kind: 'ignored', eventId, type, reason: 'unhandled_type' };
      return {
        kind: 'invoice_paid',
        eventId,
        type,
        invoiceId,
        subscriptionId,
        sessionHint: uuidOf(record(details?.metadata)?.sessionId),
        amountCents: cents(object.amount_paid),
        currency: currencyOf(object.currency),
      };
    }
    case 'customer.subscription.deleted': {
      const subscriptionId = shortId(object.id);
      if (!subscriptionId) return null;
      return { kind: 'subscription_ended', eventId, type, subscriptionId };
    }
    case 'checkout.session.expired': {
      const providerSessionId = shortId(object.id);
      if (!providerSessionId) return null;
      return { kind: 'expired', eventId, type, providerSessionId };
    }
    case 'charge.refunded':
      return {
        kind: 'refund',
        eventId,
        type,
        amountCents: cents(object.amount_refunded),
        currency: currencyOf(object.currency),
        providerRef: shortId(object.payment_intent) ?? shortId(object.id),
      };
    default:
      return { kind: 'ignored', eventId, type, reason: 'unhandled_type' };
  }
}

/**
 * The form Stripe's API takes: one line item whose amount is the SQL amount, nothing from the client.
 * In subscription mode (a monthly donation) the price recurs every month and the session id goes on the
 * subscription's metadata (Stripe refuses `payment_intent_data` there), so every invoice names it.
 */
export function stripeCheckoutForm(input: CheckoutInput): URLSearchParams {
  const subscription = input.mode === 'subscription';
  const form = new URLSearchParams();
  form.set('mode', subscription ? 'subscription' : 'payment');
  form.set('success_url', input.successUrl);
  form.set('cancel_url', input.cancelUrl);
  form.set('client_reference_id', input.sessionId);
  form.set('metadata[sessionId]', input.sessionId);
  if (subscription) form.set('subscription_data[metadata][sessionId]', input.sessionId);
  else form.set('payment_intent_data[metadata][sessionId]', input.sessionId);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', input.currency.toLowerCase());
  form.set('line_items[0][price_data][unit_amount]', String(input.amountCents));
  form.set('line_items[0][price_data][product_data][name]', input.description);
  if (subscription) form.set('line_items[0][price_data][recurring][interval]', 'month');
  if (input.expiresAt !== undefined) form.set('expires_at', String(input.expiresAt));
  if (input.locale) form.set('locale', input.locale);
  return form;
}

export interface StripeConfig {
  secretKey: string;
  webhookSecret: string;
}

export function stripePaymentProvider(config: StripeConfig, deps: HttpDeps): PaymentProvider {
  const unavailable = () => new EdgeError('edgeErrors.errors.serverError', 503);
  return {
    name: 'stripe',
    enabled: true,
    async createCheckout(input): Promise<CheckoutResult> {
      let response: Response;
      try {
        response = await deps.fetch(`${STRIPE_API}/checkout/sessions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.secretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            // A retry for the same prepared session gets the same Stripe session back.
            'Idempotency-Key': `dm-checkout-${input.sessionId}`,
          },
          body: stripeCheckoutForm(input).toString(),
          signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
        });
      } catch {
        throw unavailable();
      }
      let body: Record<string, unknown> | undefined;
      try {
        body = record(await response.json());
      } catch {
        body = undefined;
      }
      const url = typeof body?.url === 'string' ? body.url : '';
      const providerSessionId = shortId(body?.id);
      if (!response.ok || !providerSessionId || !/^https:\/\//.test(url)) throw unavailable();
      return { url, providerSessionId };
    },
    async cancelSubscription(providerSubscriptionId): Promise<void> {
      if (!shortId(providerSubscriptionId)) throw unavailable();
      let response: Response;
      try {
        response = await deps.fetch(
          `${STRIPE_API}/subscriptions/${encodeURIComponent(providerSubscriptionId)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${config.secretKey}` },
            signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
          },
        );
      } catch {
        throw unavailable();
      }
      let body: Record<string, unknown> | undefined;
      try {
        body = record(await response.json());
      } catch {
        body = undefined;
      }
      // a subscription Stripe no longer knows (404) counts as stopped: no month can be charged
      if (response.ok ? body?.status !== 'canceled' : response.status !== 404) throw unavailable();
    },
    async verifyWebhook(rawBody, headers: HeaderBag, nowMs): Promise<WebhookVerdict> {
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
  };
}
