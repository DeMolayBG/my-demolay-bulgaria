import { BookOpenIcon, SmartphoneIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { ShowTourAgain } from '@/features/tours/components/ShowTourAgain';

import { useIntro } from '../introContext';

/**
 * "Getting started" (More and Help): the welcome page, the install guide and the tour replay.
 * Hidden outside the signed-in shell.
 */
export function GettingStartedLinks({
  className,
  withTour = false,
}: {
  className?: string;
  withTour?: boolean;
}) {
  const { t } = useTranslation();
  const actions = useIntro();
  if (!actions) return null;
  return (
    <section aria-labelledby="getting-started" className={cn('flex flex-col gap-2', className)}>
      <h2 id="getting-started" className="text-sm font-medium text-muted-foreground">
        {t('intro.links.title')}
      </h2>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" variant="outline" onClick={actions.openWelcome}>
          <BookOpenIcon aria-hidden="true" />
          {t('intro.links.welcome')}
        </Button>
        <Button type="button" variant="outline" onClick={actions.openInstall}>
          <SmartphoneIcon aria-hidden="true" />
          {t('intro.links.install')}
        </Button>
        {withTour ? <ShowTourAgain /> : null}
      </div>
    </section>
  );
}
