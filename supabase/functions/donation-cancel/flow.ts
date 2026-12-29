/**
 * `POST donation-cancel` (signed-in donor; owner, 2026-12-29: a monthly donation can be cancelled at
 * any time). The function reads the caller's own active monthly donation with the caller's token
 * (`donation_cancel_target`: anyone else's, or one already stopped, is 404), asks the provider to
 * cancel the subscription at once, so no later month is charged, and then records it with the
 * service key (`service_donation_subscription_cancel`, audited). The provider's own
 * `customer.subscription.deleted` event arrives later through payment-webhook and changes nothing more.
 * It is not a payment path: no money moves.
 */
import {
  donationCancelRequestSchema,
  donationCancelResponseSchema,
  type DonationCancelResponse,
} from '../../contracts/functions.ts';
import { donationCancelTargetSchema } from '../../contracts/donations.ts';
import type { Config } from '../_shared/core/config.ts';
import { EdgeError } from '../_shared/core/errors.ts';
import { providerDisabled, type PaymentProvider } from '../_shared/core/providers/payments.ts';
import { callRpc, type RpcClient } from '../_shared/core/signupCounters.ts';
import { requireUser, type ClaimsVerifier } from '../_shared/deno/clients.ts';
import { allowedOrigins, loadConfig, type Env } from '../_shared/deno/env.ts';
import { handle } from '../_shared/deno/serve.ts';

export interface CancelDeps {
  /** The service client: `service_donation_subscription_cancel`. */
  service: () => RpcClient;
  /** Acts as the caller, so SQL decides whose donation it is. */
  user: (req: Request) => RpcClient;
  verify: ClaimsVerifier;
  provider: (config: Config) => PaymentProvider;
  write?: (line: string) => void;
}

export function donationCancelHandler(env: Env, deps: CancelDeps) {
  return handle(
    {
      name: 'donation-cancel',
      methods: ['POST'],
      origins: allowedOrigins(env),
      schema: donationCancelRequestSchema,
      ...(deps.write && { write: deps.write }),
    },
    async ({ req, body, log }): Promise<DonationCancelResponse> => {
      const { userId } = await requireUser(req, deps.verify);
      let provider: PaymentProvider;
      try {
        provider = deps.provider(loadConfig(env));
      } catch {
        log.error('configuration_invalid');
        throw new EdgeError('edgeErrors.errors.notConfigured', 503);
      }
      if (!provider.enabled) throw providerDisabled();

      const target = donationCancelTargetSchema.safeParse(
        await callRpc(deps.user(req), 'donation_cancel_target', {
          p_subscription: body.subscriptionId,
        }),
      );
      if (!target.success) {
        log.error('target_unexpected');
        throw new EdgeError('edgeErrors.errors.serverError', 500);
      }
      await provider.cancelSubscription(target.data.providerSubscriptionId);
      const answer = donationCancelResponseSchema.safeParse(
        await callRpc(deps.service(), 'service_donation_subscription_cancel', {
          p_subscription: target.data.subscriptionId,
          p_actor: userId,
        }),
      );
      if (!answer.success) {
        log.error('cancel_unexpected');
        throw new EdgeError('edgeErrors.errors.serverError', 500);
      }
      log.info('donation_cancelled', {
        subscriptionId: answer.data.subscriptionId,
        provider: provider.name,
      });
      return answer.data;
    },
  );
}
