import type { AuditRepository } from './auditRepository';
import type { AuthRepository } from './authRepository';
import type { ChapterRepository } from './chapterRepository';
import type { ChapterSetupRepository } from './chapterSetupRepository';
import type { DonationRepository } from './donationRepository';
import type { DuesRepository } from './duesRepository';
import type { EventRepository } from './eventRepository';
import type { HelpdeskRepository } from './helpdeskRepository';
import type { InvitationRepository } from './invitationRepository';
import type { LegalRepository } from './legalRepository';
import type { MemberRepository } from './memberRepository';
import type { NotificationRepository } from './notificationRepository';
import type { ChapterQuestionnaireRepository } from './chapterQuestionnaireRepository';
import type { OnboardingRepository } from './onboardingRepository';
import type { ClaimRepository } from './claimRepository';
import type { MinorRepository } from './minorRepository';
import type { ParentRepository } from './parentRepository';
import type { MinutesRepository } from './minutesRepository';
import type { OfficeRepository } from './officeRepository';
import type { PersonRepository } from './personRepository';
import type { PostRepository } from './postRepository';
import type { ResourceRepository } from './resourceRepository';
import type { RoleRepository } from './roleRepository';
import type { SignupRepository } from './signupRepository';
import type { SyncRepository } from './syncRepository';
import type { ChatRepository } from './chatRepository';
import type { CommentRepository } from './commentRepository';
import type { EngagementRepository } from './engagementRepository';
import type { PointsRepository } from './pointsRepository';
import type { FaqRepository } from './faqRepository';
import type { ApplicationRepository } from './applicationRepository';
import type {
  EnquiryDetail,
  EnquiryList,
  EnquiryListFilter,
  EnquiryRepository,
  EnquiryStatus,
  EnquirySummary,
} from './enquiryRepository';
import type { TourRepository } from './tourRepository';
import type { UsageRepository } from './usageRepository';
import type { DataBrowserRepository } from './dataBrowserRepository';
import type { TranslationRepository } from './translationRepository';
import type { VerificationRepository } from './verificationRepository';
import type { WaveRepository } from './waveRepository';

export type {
  ApplicationRepository,
  EnquiryRepository,
  EnquiryDetail,
  EnquiryList,
  EnquiryListFilter,
  EnquiryStatus,
  EnquirySummary,
  AuditRepository,
  AuthRepository,
  ChapterQuestionnaireRepository,
  ChapterRepository,
  ChapterSetupRepository,
  ClaimRepository,
  DonationRepository,
  DuesRepository,
  EventRepository,
  HelpdeskRepository,
  InvitationRepository,
  LegalRepository,
  MemberRepository,
  MinorRepository,
  MinutesRepository,
  NotificationRepository,
  ParentRepository,
  OfficeRepository,
  OnboardingRepository,
  PersonRepository,
  PostRepository,
  ResourceRepository,
  RoleRepository,
  SignupRepository,
  SyncRepository,
  TourRepository,
  UsageRepository,
  DataBrowserRepository,
  ChatRepository,
  FaqRepository,
  CommentRepository,
  TranslationRepository,
  VerificationRepository,
  WaveRepository,
  EngagementRepository,
  PointsRepository,
};

/** The complete data API. Mock and API implementations both satisfy this contract. */
export interface Repositories {
  auth: AuthRepository;
  members: MemberRepository;
  chapters: ChapterRepository;
  posts: PostRepository;
  events: EventRepository;
  resources: ResourceRepository;
  notifications: NotificationRepository;
  audit: AuditRepository;
  roles: RoleRepository;
  sync: SyncRepository;
  translations: TranslationRepository;
  signup: SignupRepository;
  verifications: VerificationRepository;
  invitations: InvitationRepository;
  onboarding: OnboardingRepository;
  chapterQuestionnaire: ChapterQuestionnaireRepository;
  helpdesk: HelpdeskRepository;
  /** The registry of people (M2d). */
  people: PersonRepository;
  waves: WaveRepository;
  claims: ClaimRepository;
  minors: MinorRepository;
  /** Accepting the current legal documents again (M2i). */
  legal: LegalRepository;
  /** Dues, payments, receipts and old debts (M2f). */
  dues: DuesRepository;
  /** Role tips after the first sign-in (M2g.10). */
  tours: TourRepository;
  parents: ParentRepository;
  /** Usage analytics (M2g.1, M2g.4). */
  usage: UsageRepository;
  /** The system administrators' read-only data screen (owner 2027-01-02). */
  dataBrowser: DataBrowserRepository;
  /** Chapter offices and their terms (M2e.2). */
  offices: OfficeRepository;
  /** Meeting minutes and their attendance list (M2e.3, M2e.4). */
  minutes: MinutesRepository;
  /** The "About your chapter" questions (M2e.5). */
  chapterSetup: ChapterSetupRepository;
  /** Private messages, group chats and the reports queue (M2h). */
  chat: ChatRepository;
  /** The help center FAQ and the support address (M2h.9). */
  faq: FaqRepository;
  /** Comments on news posts (M2h.8). */
  comments: CommentRepository;
  /** Important posts, read confirmations, polls and phone notifications (M2j). */
  engagement: EngagementRepository;
  /** Membership applications and the Chairman's review (M2h.10). */
  applications: ApplicationRepository;
  /** Enquiries from the public website (M5.7). */
  enquiries: EnquiryRepository;
  /** The brothers' points (M2k). */
  points: PointsRepository;
  /** In-app donations, one-off and monthly (owner, 2026-12-29). */
  donations: DonationRepository;
}
