import { NotImplementedError } from '@/data/errors';
import type { PointsRepository } from '@/data/repositories';
import type { SupabaseDeps } from '../rpc';

/** Brothers' points (M2k): Supabase implementation. M2k.0 stub; M2k.1 to M2k.5 fill it in. */
export function createSupabasePointsRepository(_deps: SupabaseDeps): PointsRepository {
  return {
    status: () => Promise.reject(new NotImplementedError('points.status')),
    setEnabled: () => Promise.reject(new NotImplementedError('points.setEnabled')),
    catalogue: () => Promise.reject(new NotImplementedError('points.catalogue')),
    setCatalogue: () => Promise.reject(new NotImplementedError('points.setCatalogue')),
    chapterTable: () => Promise.reject(new NotImplementedError('points.chapterTable')),
    person: () => Promise.reject(new NotImplementedError('points.person')),
    chapterTerms: () => Promise.reject(new NotImplementedError('points.chapterTerms')),
    nationalOverview: () => Promise.reject(new NotImplementedError('points.nationalOverview')),
    console: () => Promise.reject(new NotImplementedError('points.console')),
    suggestions: () => Promise.reject(new NotImplementedError('points.suggestions')),
    record: () => Promise.reject(new NotImplementedError('points.record')),
    awardDiscretion: () => Promise.reject(new NotImplementedError('points.awardDiscretion')),
    reverse: () => Promise.reject(new NotImplementedError('points.reverse')),
    proposals: () => Promise.reject(new NotImplementedError('points.proposals')),
    propose: () => Promise.reject(new NotImplementedError('points.propose')),
    vote: () => Promise.reject(new NotImplementedError('points.vote')),
    withdraw: () => Promise.reject(new NotImplementedError('points.withdraw')),
    closeMonth: () => Promise.reject(new NotImplementedError('points.closeMonth')),
    adminApply: () => Promise.reject(new NotImplementedError('points.adminApply')),
    inactive: () => Promise.reject(new NotImplementedError('points.inactive')),
    markContacted: () => Promise.reject(new NotImplementedError('points.markContacted')),
    weekPlan: () => Promise.reject(new NotImplementedError('points.weekPlan')),
    setWeekPlan: () => Promise.reject(new NotImplementedError('points.setWeekPlan')),
    cycles: () => Promise.reject(new NotImplementedError('points.cycles')),
    leadLag: () => Promise.reject(new NotImplementedError('points.leadLag')),
    eventActivity: () => Promise.reject(new NotImplementedError('points.eventActivity')),
    setEventActivity: () => Promise.reject(new NotImplementedError('points.setEventActivity')),
  };
}
