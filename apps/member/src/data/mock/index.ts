import type { Repositories } from '@/data/repositories';

import { createMockAuditRepository } from './repositories/auditRepository';
import { createMockAuthRepository } from './repositories/authRepository';
import { createMockChapterRepository } from './repositories/chapterRepository';
import { createMockChapterSetupRepository } from './repositories/chapterSetupRepository';
import { createMockDonationRepository } from './repositories/donationRepository';
import { createMockDuesRepository } from './repositories/duesRepository';
import { createMockEventRepository } from './repositories/eventRepository';
import { createMockHelpdeskRepository } from './repositories/helpdeskRepository';
import { createMockInvitationRepository } from './repositories/invitationRepository';
import { createMockLegalRepository } from './repositories/legalRepository';
import { createMockMemberRepository } from './repositories/memberRepository';
import { createMockNotificationRepository } from './repositories/notificationRepository';
import { createMockChapterQuestionnaireRepository } from './repositories/chapterQuestionnaireRepository';
import { createMockOnboardingRepository } from './repositories/onboardingRepository';
import { createMockClaimRepository } from './repositories/claimRepository';
import { createMockMinorRepository } from './repositories/minorRepository';
import { createMockMinutesRepository } from './repositories/minutesRepository';
import { createMockOfficeRepository } from './repositories/officeRepository';
import { createMockPersonRepository } from './repositories/personRepository';
import { createMockPostRepository } from './repositories/postRepository';
import { createMockResourceRepository } from './repositories/resourceRepository';
import { createMockRoleRepository } from './repositories/roleRepository';
import { createMockSignupRepository } from './repositories/signupRepository';
import { createMockSyncRepository } from './repositories/syncRepository';
import { createMockParentRepository } from './repositories/parentRepository';
import { createMockChatRepository } from './repositories/chatRepository';
import { createMockCommentRepository } from './repositories/commentRepository';
import { createMockEngagementRepository } from './repositories/engagementRepository';
import { createMockPointsRepository } from './repositories/pointsRepository';
import { createMockFaqRepository } from './repositories/faqRepository';
import { createMockApplicationRepository } from './repositories/applicationRepository';
import { createMockEnquiryRepository } from './repositories/enquiryRepository';
import { createMockTourRepository } from './repositories/tourRepository';
import { createMockUsageRepository } from './repositories/usageRepository';
import { createMockDataBrowserRepository } from './repositories/dataBrowserRepository';
import { createMockTranslationRepository } from './repositories/translationRepository';
import { createMockVerificationRepository } from './repositories/verificationRepository';
import { createMockWaveRepository } from './repositories/waveRepository';

/** All mock repositories backed by the session-scoped store (src/data/store). */
export function createMockRepositories(): Repositories {
  return {
    auth: createMockAuthRepository(),
    members: createMockMemberRepository(),
    chapters: createMockChapterRepository(),
    posts: createMockPostRepository(),
    events: createMockEventRepository(),
    resources: createMockResourceRepository(),
    notifications: createMockNotificationRepository(),
    audit: createMockAuditRepository(),
    roles: createMockRoleRepository(),
    sync: createMockSyncRepository(),
    translations: createMockTranslationRepository(),
    signup: createMockSignupRepository(),
    verifications: createMockVerificationRepository(),
    invitations: createMockInvitationRepository(),
    onboarding: createMockOnboardingRepository(),
    chapterQuestionnaire: createMockChapterQuestionnaireRepository(),
    helpdesk: createMockHelpdeskRepository(),
    people: createMockPersonRepository(),
    waves: createMockWaveRepository(),
    claims: createMockClaimRepository(),
    minors: createMockMinorRepository(),
    legal: createMockLegalRepository(),
    dues: createMockDuesRepository(),
    tours: createMockTourRepository(),
    parents: createMockParentRepository(),
    usage: createMockUsageRepository(),
    dataBrowser: createMockDataBrowserRepository(),
    offices: createMockOfficeRepository(),
    minutes: createMockMinutesRepository(),
    chapterSetup: createMockChapterSetupRepository(),
    chat: createMockChatRepository(),
    faq: createMockFaqRepository(),
    comments: createMockCommentRepository(),
    engagement: createMockEngagementRepository(),
    applications: createMockApplicationRepository(),
    enquiries: createMockEnquiryRepository(),
    points: createMockPointsRepository(),
    donations: createMockDonationRepository(),
  };
}
