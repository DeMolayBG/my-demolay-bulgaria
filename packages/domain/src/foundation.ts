/**
 * The Foundation's payment details and legal identity, shared by apps/member and apps/web. This is the
 * only file that names the IBAN (apps/member/src/config/foundation.test.ts searches both apps). The bank
 * name is a translation; `bankKey` is its key in the member app. Pure TypeScript: no React.
 */

export const FOUNDATION_PAYMENT_DETAILS = {
  holder: 'Фондация „Дьо Моле България“',
  iban: 'BG88UNCR70001525218144',
  bic: 'UNCRBGSF',
  bankKey: 'dues.bank.unicredit',
} as const;

/** Who issues the receipts (the legal entity of the Foundation, as the owner gave it on 2026-12-23). */
export const FOUNDATION_RECEIPT_IDENTITY = {
  legalName: 'Фондация „Дьо Моле България“',
  registrationLabel: 'ЕИК',
  registrationNumber: '207264054',
  address: {
    city: 'гр. София',
    postalCode: '1680',
    district: 'р-н Красно село',
    neighbourhood: 'ж.к. Борово',
    street: 'ул. Невестина скала № 16',
  },
} as const;

/** The address on one line, the way a receipt prints it. */
export function foundationAddressLine(): string {
  const a = FOUNDATION_RECEIPT_IDENTITY.address;
  return `${a.city}, п.к. ${a.postalCode}, ${a.district}, ${a.neighbourhood}, ${a.street}`;
}
