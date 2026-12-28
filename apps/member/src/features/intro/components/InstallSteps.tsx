import {
  CopyIcon,
  DownloadIcon,
  EllipsisVerticalIcon,
  MonitorDownIcon,
  SmartphoneIcon,
  SquarePlusIcon,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import type { PwaInstallState } from '@/features/shell/pwa/usePwaInstall';

import { stepListOf, type StepList } from '../installSteps';

/** The iOS Share icon (a square open at the top with an arrow pointing up), drawn inline: Apple's own glyph. */
export function IosShareIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      data-testid="ios-share-icon"
    >
      <path d="M12 3v12" />
      <path d="m8 7 4-4 4 4" />
      <path d="M8 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2" />
    </svg>
  );
}

type StepIcon = LucideIcon | ComponentType<{ className?: string }>;
const STEP_ICONS: Record<StepList, readonly StepIcon[]> = {
  iosSafari: [IosShareIcon, SquarePlusIcon, DownloadIcon, SmartphoneIcon],
  iosChrome: [IosShareIcon, SquarePlusIcon, DownloadIcon, SmartphoneIcon],
  android: [SmartphoneIcon, EllipsisVerticalIcon, SquarePlusIcon, DownloadIcon],
  desktop: [MonitorDownIcon, MonitorDownIcon, DownloadIcon],
};

export function StepsList({ list, formal = false }: { list: StepList; formal?: boolean }) {
  const { t } = useTranslation();
  const root = formal ? 'intro.install.stepsFormal' : 'intro.install.steps';
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {STEP_ICONS[list].map((Icon, index) => (
        <li key={index} className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
          >
            {index + 1}
          </span>
          <Icon aria-hidden="true" className="mt-1 size-5 shrink-0 text-primary" />
          <span className="pt-1">{t(`${root}.${list}.${index + 1}`)}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * How to put the app on this device. Where the browser allows it (Chrome, Edge and Samsung Internet on Android, and
 * Chrome or Edge on a computer, through `beforeinstallprompt`) one big button installs it, with the manual steps
 * below as a fallback. iPhone and iPad have no such button: the exact Safari steps (or Chrome's Share button on iOS
 * 16.4 and later), and in any other iOS browser first a "copy the link and open Safari" step.
 */
export function InstallSteps({
  pwa,
  formal = false,
  onAccepted,
}: {
  pwa: Pick<PwaInstallState, 'platform' | 'iosRoute' | 'canPrompt' | 'promptInstall'>;
  formal?: boolean;
  onAccepted?: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const f = (key: string) => t(`intro.install.${key}${formal ? 'Formal' : ''}`);
  const list = stepListOf(pwa.platform, pwa.iosRoute);

  const copy = () => {
    const link = `${window.location.origin}/`;
    void navigator.clipboard?.writeText(link).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {pwa.canPrompt ? (
        <>
          <Button
            type="button"
            size="lg"
            className="w-full"
            onClick={() =>
              void pwa.promptInstall().then((outcome) => {
                if (outcome === 'accepted') onAccepted?.();
              })
            }
          >
            <DownloadIcon aria-hidden="true" />
            {f('now')}
          </Button>
          <p className="text-sm text-muted-foreground">{f('nowHint')}</p>
          <p className="text-sm font-medium">{f('manual')}</p>
        </>
      ) : null}
      {pwa.platform === 'ios' ? (
        <p className="text-sm text-muted-foreground">{t('intro.install.iosNoButton')}</p>
      ) : null}
      {pwa.platform === 'ios' && pwa.iosRoute === 'other' ? (
        <div className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning-soft p-3 text-sm">
          <p>{f('openInSafari')}</p>
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={copy}>
            <CopyIcon aria-hidden="true" />
            {f('copyLink')}
          </Button>
          {copied ? <p role="status">{t('intro.install.copied')}</p> : null}
        </div>
      ) : null}
      <StepsList list={list} formal={formal} />
    </div>
  );
}
