import { ClipboardListIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCan } from '@/auth';
import { Section } from '@/components/common/Section';
import { Button } from '@/components/ui/button';
import { useChapterSetupGaps } from '@/data/hooks';
import type { ID } from '@/domain';
import { setupStillOpen } from '@/domain/rules/chapterSetup';

import { ReviewPanel } from './ReviewPanel';
import { SetupStep } from './SetupStep';

/**
 * The My Chapter card of "About your chapter" (owner answer 5): shown to holders of
 * `chapter.setup.answer` while questions are open, with the review panel for the Chairman.
 */
export function ChapterSetupCard({ chapterId }: { chapterId: ID }) {
  const { t } = useTranslation();
  const mayAnswer = useCan('chapter.setup.answer', { chapterId });
  const gaps = useChapterSetupGaps(chapterId, { enabled: mayAnswer });
  const [open, setOpen] = useState(false);
  if (!mayAnswer || !gaps.data) return null;
  const showCard = setupStillOpen(gaps.data);
  return (
    <>
      {showCard ? (
        <Section
          title={t('chapterSetup.card.title')}
          description={t('chapterSetup.card.description')}
        >
          {open ? (
            <SetupStep
              chapterId={chapterId}
              onDone={() => setOpen(false)}
              onLater={() => setOpen(false)}
            />
          ) : (
            <div>
              <Button type="button" onClick={() => setOpen(true)}>
                <ClipboardListIcon aria-hidden="true" />
                {t('chapterSetup.card.open')}
              </Button>
            </div>
          )}
        </Section>
      ) : null}
      <ReviewPanel chapterId={chapterId} />
    </>
  );
}
