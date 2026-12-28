import { useEffect, useRef } from 'react';

import { useChapterSetupGaps, useCurrentMember } from '@/data/hooks';

import { SetupStep } from './SetupStep';

/**
 * The wizard's "About your chapter" step (registered in `features/welcome/extraSteps.ts`). It never
 * blocks sign-in: when the chapter cannot be read for this person the wizard moves on.
 */
export function ChapterSetupWelcomeStep({
  onDone,
  onLater,
}: {
  onDone: () => void;
  onLater: () => void;
}) {
  const member = useCurrentMember();
  const chapterId = member.data?.chapterId ?? null;
  const gaps = useChapterSetupGaps(chapterId);
  const failed = member.isError || gaps.isError;
  const moved = useRef(false);
  useEffect(() => {
    if (failed && !moved.current) {
      moved.current = true;
      onDone();
    }
  }, [failed, onDone]);
  if (!chapterId || failed) return null;
  return <SetupStep chapterId={chapterId} onDone={onDone} onLater={onLater} />;
}
