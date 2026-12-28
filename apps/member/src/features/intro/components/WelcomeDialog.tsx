import {
  HandHeartIcon,
  LightbulbIcon,
  MegaphoneIcon,
  SparklesIcon,
  type LucideIcon,
} from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { useWelcomeTexts } from '@/data/hooks';
import { WELCOME_SECTIONS, type WelcomeAudience, type WelcomeSection } from '@/domain';
import { useLocale } from '@/i18n/public';

import { PlainText } from './PlainText';

const ICONS: Record<WelcomeSection, LucideIcon> = {
  whatsNew: SparklesIcon,
  rules: HandHeartIcon,
  advice: LightbulbIcon,
  requests: MegaphoneIcon,
};

export interface WelcomeDialogProps {
  audience: WelcomeAudience;
  /** Continue: the caller marks the page seen. */
  onContinue: () => void;
  /** Escape, the close button or a swipe: nothing is marked. */
  onDismiss: () => void;
}

/**
 * "Welcome to My DeMolay": what is new, the rules, advice and the leadership's requests. A section a
 * system administrator replaced (welcome_texts) shows that text; otherwise the default of the app.
 */
export function WelcomeDialog({ audience, onContinue, onDismiss }: WelcomeDialogProps) {
  const { t } = useTranslation();
  const { lang } = useLocale();
  const stored = useWelcomeTexts();
  const finished = useRef(false);
  const formal = audience === 'parent';

  const textFor = (section: WelcomeSection) =>
    stored.data?.[audience][lang][section] || t(`intro.defaults.${audience}.${section}`);

  return (
    <ResponsiveDialog
      open
      size="lg"
      className="md:max-h-[90dvh] md:overflow-y-auto"
      onOpenChange={(open) => {
        if (!open && !finished.current) onDismiss();
      }}
      title={t(formal ? 'intro.welcome.titleFormal' : 'intro.welcome.title')}
      description={t(formal ? 'intro.welcome.leadFormal' : 'intro.welcome.lead')}
      footer={
        <Button
          type="button"
          onClick={() => {
            finished.current = true;
            onContinue();
          }}
        >
          {t('intro.welcome.continue')}
        </Button>
      }
    >
      {stored.isPending ? (
        <p className="text-muted-foreground" role="status">
          {t('intro.welcome.loading')}
        </p>
      ) : (
        <div className="flex flex-col gap-5" data-testid="welcome-page">
          {WELCOME_SECTIONS.map((section) => {
            const Icon = ICONS[section];
            return (
              <section key={section} aria-labelledby={`welcome-${section}`} className="flex gap-3">
                <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
                <div className="flex min-w-0 flex-col gap-1.5">
                  <h3 id={`welcome-${section}`} className="font-semibold">
                    {t(`intro.welcome.sections.${section}`)}
                  </h3>
                  <PlainText text={textFor(section)} className="text-sm" />
                </div>
              </section>
            );
          })}
        </div>
      )}
    </ResponsiveDialog>
  );
}
