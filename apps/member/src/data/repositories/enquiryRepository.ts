import type {
  EnquiryDetail,
  EnquiryList,
  EnquiryStatus,
  EnquirySummary,
} from '@db/contracts/enquiries';

import type { ID, ISODateTime } from '@/domain';

export type { EnquiryDetail, EnquiryList, EnquiryStatus, EnquirySummary };

export interface EnquiryListFilter {
  status?: EnquiryStatus;
  chapterId?: ID;
  /** 1 to 100; default 50. */
  limit?: number;
  /** The `createdAt` of the last row shown: pages backwards. */
  before?: ISODateTime;
}

/**
 * Enquiries from the public website (M5.7), `enquiry.manage` in scope. SQL is the source of truth
 * (20260101996030); the mock repeats its rules with the same error keys. The app never sends
 * anything to the enquirer, and the public form is the website's, not this repository's.
 */
export interface EnquiryRepository {
  /** POST rpc/enquiry_list: newest first, without message or contact details. */
  list(filter?: EnquiryListFilter): Promise<EnquiryList>;
  /** POST rpc/enquiry_get: one in full. Unknown and out of scope are both NotFoundError. */
  get(id: ID): Promise<EnquiryDetail>;
  /** POST rpc/enquiry_set_status: answered, closed or new again; audited. */
  setStatus(id: ID, status: EnquiryStatus): Promise<EnquiryDetail>;
  /** POST rpc/enquiry_delete: for a person who asks to be forgotten; audited with the id only. */
  delete(id: ID): Promise<void>;
}
