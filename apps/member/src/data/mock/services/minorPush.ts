import { db } from '@/data/store';
import type { ID, MinorPushOff, PushSwitchCategory } from '@/domain';
import { isMinor } from '@/domain/rules/people';
import { clock } from '@/lib/clock';

/**
 * A parent's phone-notification switches for a minor (M2j decision 7), the mock twin of
 * `internal.minor_push_off` and `internal.minor_push_blocked` (20260101990500). The age is read at
 * the time of the call, so the switches lapse on the 18th birthday.
 */
export function memberIsMinor(userId: ID): boolean {
  const member = db.get('members', userId);
  return (
    !!member && member.memberType !== 'parent' && isMinor(member.private.birthDate, clock.now())
  );
}

export function minorPushOff(userId: ID): MinorPushOff | null {
  const row = db.get('minorPushControls', userId);
  if (!row || (!row.allOff && row.offCategories.length === 0) || !memberIsMinor(userId))
    return null;
  return { allOff: row.allOff, categories: [...row.offCategories] };
}

export function minorPushBlocked(userId: ID, category: PushSwitchCategory): boolean {
  const off = minorPushOff(userId);
  return !!off && (off.allOff || off.categories.includes(category));
}
