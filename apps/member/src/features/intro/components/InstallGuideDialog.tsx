import {
  CheckCircle2Icon,
  MonitorIcon,
  SmartphoneIcon,
  TabletSmartphoneIcon,
  type LucideIcon,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ResponsiveDialog } from '@/components/common/ResponsiveDialog';
import { Button } from '@/components/ui/button';
import { usePwaInstall, type PwaPlatform } from '@/features/shell/pwa/usePwaInstall';

import { stepListOf } from '../installSteps';
import { InstallSteps, StepsList } from './InstallSteps';

const PLATFORMS: readonly PwaPlatform[] = ['ios', 'android', 'desktop'];
const ICONS: Record<PwaPlatform, LucideIcon> = {
  ios: TabletSmartphoneIcon,
  android: SmartphoneIcon,
  desktop: MonitorIcon,
};
export interface InstallGuideDialogProps {
  /** Parents are addressed formally in Bulgarian. */
  formal?: boolean;
  /** Done (or a completed install): the caller marks the guide seen. */
  onDone: () => void;
  /** Escape, the close button or a swipe: nothing is marked. */
  onDismiss: () => void;
}

/**
 * "Add My DeMolay to your phone": only the steps of the device in use (InstallSteps: one big install button where
 * the browser offers it, the exact Share-sheet steps on iPhone and iPad), and the other devices folded below. When
 * the app already runs installed, it says so (the automatic guide is not shown at all then).
 */
export function InstallGuideDialog({ formal = false, onDone, onDismiss }: InstallGuideDialogProps) {
  const { t } = useTranslation();
  const pwa = usePwaInstall();
  const finished = useRef(false);
  const [accepted, setAccepted] = useState(false);
  const PlatformIcon = ICONS[pwa.platform];
  const done = () => {
    finished.current = true;
    onDone();
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open && !finished.current) onDismiss();
      }}
      title={t('intro.install.title')}
      description={t(formal ? 'intro.install.leadFormal' : 'intro.install.lead')}
      footer={
        <Button type="button" onClick={done}>
          {t('intro.install.done')}
        </Button>
      }
    >
      {pwa.isInstalled || accepted ? (
        <p className="flex items-center gap-2" role="status">
          <CheckCircle2Icon aria-hidden="true" className="size-5 text-primary" />
          {t(accepted ? 'intro.install.accepted' : 'intro.install.installed')}
        </p>
      ) : (
        <div className="flex flex-col gap-4" data-testid="install-guide">
          <section aria-labelledby="install-this-device" className="flex gap-3">
            <PlatformIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex min-w-0 flex-col gap-2">
              <h3 id="install-this-device" className="font-semibold">
                {t(`intro.install.platforms.${pwa.platform}`)}
              </h3>
              <InstallSteps pwa={pwa} formal={formal} onAccepted={() => setAccepted(true)} />
            </div>
          </section>
          <details className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              {t('intro.install.otherDevices')}
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              {PLATFORMS.filter((p) => p !== pwa.platform).map((platform) => {
                const Icon = ICONS[platform];
                return (
                  <section
                    key={platform}
                    className="flex gap-3"
                    aria-label={t(`intro.install.platforms.${platform}`)}
                  >
                    <Icon
                      aria-hidden="true"
                      className="mt-0.5 size-5 shrink-0 text-muted-foreground"
                    />
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="text-sm font-medium">
                        {t(`intro.install.platforms.${platform}`)}
                      </p>
                      <StepsList list={stepListOf(platform, 'safari')} formal={formal} />
                    </div>
                  </section>
                );
              })}
            </div>
          </details>
        </div>
      )}
    </ResponsiveDialog>
  );
}
