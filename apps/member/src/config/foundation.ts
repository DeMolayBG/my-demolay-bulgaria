/**
 * The Foundation's details live in packages/domain, because the public website shows them too. The member
 * app keeps importing them from here, together with its own card payment switch.
 */
export {
  FOUNDATION_PAYMENT_DETAILS,
  FOUNDATION_RECEIPT_IDENTITY,
  foundationAddressLine,
} from '@demolay-bg/domain/foundation';

export type CardPaymentState = 'off' | 'on';

/**
 * Whether the card button may be offered: the build switch `VITE_PAYMENTS_STRIPE` (`on` or `off`) AND the server's say
 * (`paymentProvider` of the overview). The server is the authority; the switch only turns the button off earlier.
 */
export function cardPaymentsAvailable(
  buildSwitch: string | undefined,
  serverProvider: 'ready' | 'disabled',
): boolean {
  return buildSwitch === 'on' && serverProvider === 'ready';
}

/** The build switch as the app reads it. */
export function cardPaymentsBuildSwitch(): CardPaymentState {
  return import.meta.env.VITE_PAYMENTS_STRIPE === 'on' ? 'on' : 'off';
}
