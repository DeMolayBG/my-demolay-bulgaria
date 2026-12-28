import type { Role, ScopeLevel } from './access';
import type { EntityType, ID, ISODateTime, LocalizedMessage, PageQuery, PersonRef } from './common';

/** Dotted audit actions. Labels: i18n key `auditActions.<action>`. */
export const AUDIT_ACTIONS = [
  'auth.login',
  'auth.logout',
  'auth.login_failed',
  'auth.lockout',
  'auth.password_changed',
  'auth.password_reset',
  'post.created',
  'post.updated',
  'post.submitted',
  'post.withdrawn',
  'post.published',
  'post.returned',
  'post.archived',
  'post.restored',
  'post.public_approved',
  'event.created',
  'event.updated',
  'event.published',
  'event.cancelled',
  'event.capacity_changed',
  'event.visibility_changed',
  'event.imported',
  'event.added',
  'event.details_filled',
  'event.placeholder_dismissed',
  'event.note_added',
  'attendance.recorded',
  'resource.created',
  'resource.imported',
  'resource.updated',
  'resource.archived',
  'resource.restored',
  'resource.downloaded',
  'member.status_changed',
  'member.profile_updated',
  'member.private_viewed',
  'member.phone_changed',
  'member.email_changed',
  'member.consent_changed',
  'member.consents_reaccepted',
  'account.signup_submitted',
  'account.approved',
  'account.rejected',
  'invitation.created',
  'invitation.revoked',
  'invitation.accepted',
  'invitation.resent',
  'role.assigned',
  'role.removed',
  'special_assignment.created',
  'special_assignment.revoked',
  'mapping.created',
  'mapping.updated',
  'mapping.deleted',
  'chapter.created',
  'chapter.updated',
  'chapter_questionnaire.saved',
  'chapter_questionnaire.reviewed',
  'chapter_questionnaire.switched',
  'setting.europe_coordinator_set',
  'notification.broadcast',
  'sync.started',
  'sync.completed',
  'sync.exception_resolved',
  'sync.exception_ignored',
  'sync.validated',
  'sync.failed',
  'sync.discarded',
  'audit.exported',
  'translation.updated',
  'translation.reviewed',
  'helpdesk.ticket_created',
  'helpdesk.ticket_replied',
  'helpdesk.ticket_closed',
  'helpdesk.ticket_reopened',
  'helpdesk.ticket_viewed',
  'demo.role_switched',
  'demo.data_reset',
  'person.imported',
  'person.viewed',
  'person.restricted_viewed',
  'person.updated',
  'person.chapter_listed',
  'person.birth_date_supplied',
  'person.chapter_picked',
  'person.birth_date_confirmed',
  'person.claim_sent',
  'person.claimed',
  'wave.opened',
  'wave.reminded',
  'wave.closed',
  'wave.assigned',
  'parent.invited',
  'parent.linked',
  'parent.consent_given',
  'minor.review_approved',
  'minor.review_rejected',
  'member.promoted_senior',
  'member.admin_bootstrapped',
  'chapter.code_mapped',
  'enrichment.viewed',
  'dues.plan_set',
  'dues.rate_set',
  'dues.settings_set',
  'dues.run_completed',
  'dues.payment_recorded',
  'dues.payment_voided',
  'dues.charge_adjusted',
  'dues.legacy_imported',
  'dues.receipt_issued',
  'dues.checkout_started',
  'dues.provider_event_applied',
  'dues.provider_event_rejected',
  'dues.exported',
  'donation.checkout_started',
  'donation.payment_received',
  'donation.subscription_started',
  'donation.subscription_cancelled',
  'donation.provider_event_rejected',
  'resource.submitted',
  'resource.approved',
  'resource.rejected',
  'resource.withdrawn',
  'usage.user_viewed',
  'parent_post.submitted',
  'parent_post.approved',
  'parent_post.rejected',
  'parent_post.withdrawn',
  'office.recorded',
  'office.ended',
  'office.corrected',
  'office.vacancy_flagged',
  'minutes.drafted',
  'minutes.updated',
  'minutes.submitted',
  'minutes.returned',
  'minutes.approved',
  'minutes.reopened',
  'minutes.ballot_viewed',
  'chapter_setup.answered',
  'chapter_setup.applied',
  'chapter_setup.rejected',
  'chat.conversation_reported',
  'chat.report_read',
  'chat.report_closed',
  'chat.message_hidden',
  'chat.message_unhidden',
  'chat.member_muted',
  'chat.member_unmuted',
  'comment.hidden',
  'comment.unhidden',
  'faq.created',
  'faq.updated',
  'faq.deleted',
  'faq.reordered',
  'setting.changed',
  'application.submitted',
  'application.updated',
  'application.review_started',
  'application.step_recorded',
  'application.marked_ready',
  'application.ballot_recorded',
  'application.initiated',
  'application.withdrawn',
  'application.restricted_viewed',
  'calendar.imported',
  'post.engagement_set',
  'post.acks_exported',
  'post.ack_reminders_sent',
  'poll.created',
  'poll.closed',
  'event.guests_changed',
  'points.recorded',
  'points.discretion_awarded',
  'points.reversed',
  'points.proposal_opened',
  'points.proposal_voted',
  'points.proposal_approved',
  'points.proposal_rejected',
  'points.proposal_withdrawn',
  'points.proposal_expired',
  'points.month_closed',
  'points.after_close_applied',
  'points.plan_updated',
  'points.catalogue_changed',
  'points.inactive_contacted',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditMetadataScalar = string | number | boolean | null;
/**
 * SQL writes lists such as `fields`, `chapterIds` and `filterKeys` as JSON arrays (M2b input 1,
 * M4a "Mock and contract alignment" E3), so a value may also be an array of scalars.
 */
export type AuditMetadataValue = AuditMetadataScalar | readonly AuditMetadataScalar[];

export interface AuditLogEntry {
  id: ID;
  at: ISODateTime;
  /** null = system (e.g. scheduled synchronisation). */
  actorId: ID | null;
  /** Effective role at the time of the action (demo overrides are recorded as such). */
  actorRole: Role | null;
  action: AuditAction;
  entityType: EntityType;
  entityId: ID;
  /** Chapter the entity belongs to; null = national/system level. */
  chapterId: ID | null;
  scope: ScopeLevel;
  summary: LocalizedMessage;
  metadata: Record<string, AuditMetadataValue>;
}

export interface AuditLogEntryView extends AuditLogEntry {
  actor: PersonRef | null;
}

export interface AuditQuery extends PageQuery {
  search?: string;
  /** Exact action or a prefix ending in "." (e.g. "post."). */
  action?: string;
  entityType?: EntityType | 'all';
  actorId?: ID;
  /** A chapter id; null = national/system-level entries only; omit for all. */
  chapterId?: ID | null;
  from?: ISODateTime;
  to?: ISODateTime;
}
