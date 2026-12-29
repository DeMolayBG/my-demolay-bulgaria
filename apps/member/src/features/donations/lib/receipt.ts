import type { DonationReceipt } from '@/domain/types/donations';
import type { Receipt } from '@/domain/types/dues';

/** The donation receipt on the dues receipt sheet: same issuer block and print layout, purpose "donation", no period. */
export function toReceiptSheet(receipt: DonationReceipt): Receipt {
  return {
    paymentId: receipt.paymentId,
    number: receipt.number,
    state: 'valid',
    issuedAt: receipt.issuedAt,
    cancelledAt: null,
    amountCents: receipt.amountCents,
    currency: 'EUR',
    method: receipt.method === 'card' ? 'stripe' : 'bank_transfer',
    ledger: 'current',
    purpose: 'donation',
    periodFrom: null,
    periodTo: null,
    reference: receipt.reference,
    receivedOn: receipt.receivedOn,
    payer: receipt.payer,
    chapterName: receipt.chapterName,
  };
}
