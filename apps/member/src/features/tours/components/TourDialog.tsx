import { XIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import type { TourKey } from '@/domain';
import { usePwaInstall } from '@/features/shell/pwa/usePwaInstall';
import { KEEP_FOCUS_ON_NAVIGATION } from '@/lib/focus';
import { useToastsAbove } from '@/lib/toastFloor';
import { cn } from '@/lib/utils';

import { cardTitleKey, type TourCard as TourCardDefinition } from '../tourSets';
import { TourCardBody } from './TourCard';

export interface TourDialogProps {
  /** Address the reader formally (parents). */
  formal?: boolean;
  cards: ReadonlyArray<{ set: TourKey; card: TourCardDefinition }>;
  /** Готово on the last card: the shown sets are marked seen by the caller. */
  onFinish: () => void;
  /** The close button or Escape: nothing is marked, so the tour comes back next time. */
  onDismiss: () => void;
  /** A card is shown: the caller opens its screen behind the panel. */
  onShow: (card: TourCardDefinition) => void;
  /**
   * Open the first card's screen when the panel opens. Read once, at opening: the caller says no when the
   * tour opens by itself over a page the person went to (a link from an email, a reload), so the tour
   * never takes them away from it; Напред and Назад always open their card's screen.
   */
  showFirstScreen?: boolean;
}

/**
 * The role tour as a side panel (owner, 2026-12-28): a card at the bottom right on a wide screen and a
 * low sheet above the bottom navigation on a phone, with no overlay, so the real screen of each card
 * stays visible behind it. Showing a card opens its screen (the first one only when `showFirstScreen`);
 * Напред and Назад move between cards (and their screens), Готово on the last card ends the tour. There is no Skip and no separate Open.
 *
 * It is a non-modal dialog: focus moves to it when it opens and goes back when it closes, but it is not
 * trapped, so the page behind can be used with the keyboard. Escape (inside the panel) and the close
 * button mark nothing; the arrow keys go back and forward while focus is in the panel. A polite live
 * region announces each card and its place ("2 / 7").
 */
export function TourDialog({
  cards,
  formal,
  onFinish,
  onDismiss,
  onShow,
  showFirstScreen = true,
}: TourDialogProps) {
  const { t } = useTranslation();
  const pwa = usePwaInstall();
  const [index, setIndex] = useState(0);
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);
  useToastsAbove(panelRef);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const shownFirst = useRef(false);
  const onShowRef = useRef(onShow);
  useEffect(() => {
    onShowRef.current = onShow;
  });

  // On open: remember where focus was, move it to the panel, and open the first card's screen.
  useEffect(() => {
    const active = document.activeElement;
    const returnTo = active instanceof HTMLElement && active !== document.body ? active : null;
    headingRef.current?.focus({ preventScroll: true });
    if (!shownFirst.current && cards[0]) {
      shownFirst.current = true;
      if (showFirstScreen) onShowRef.current(cards[0].card);
    }
    return () => {
      // Focus went down with the panel: back to the opener if it is still on the page, else the page heading.
      const lost = !document.activeElement || document.activeElement === document.body;
      if (!lost) return;
      if (returnTo?.isConnected) {
        returnTo.focus({ preventScroll: true });
        return;
      }
      const heading = document.querySelector<HTMLElement>('main [data-page-heading]');
      if (!heading) return;
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    };
    // Once per opening: the cards do not change while the panel is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape and the arrow keys, only while focus is inside the panel (a native listener: the panel is a
  // non-modal dialog, not a widget, so it takes no React key handler).
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const listener = (event: KeyboardEvent) => onKeyDownRef.current(event);
    panel.addEventListener('keydown', listener);
    return () => panel.removeEventListener('keydown', listener);
  }, []);

  const first = index === 0;
  const last = index === cards.length - 1;

  const go = (next: number) => {
    const target = cards[next];
    if (!target || next === index) return;
    setIndex(next);
    onShow(target.card);
  };
  const back = () => go(index - 1);
  const forward = () => (last ? onFinish() : go(index + 1));

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onDismiss();
    } else if (event.key === 'ArrowLeft' && !first) {
      event.preventDefault();
      back();
    } else if (event.key === 'ArrowRight' && !last) {
      event.preventDefault();
      forward();
    }
  };
  useEffect(() => {
    onKeyDownRef.current = onKeyDown;
  });

  const entry = cards[index];
  if (!entry) return null;
  const { card } = entry;
  const title = t(cardTitleKey(card.id));

  return (
    <section
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      {...{ [KEEP_FOCUS_ON_NAVIGATION]: '' }}
      data-testid="tour-panel"
      className={cn(
        'fixed z-40 flex flex-col gap-3 border bg-popover p-4 text-popover-foreground shadow-lg',
        // phone: a low sheet above the bottom navigation, leaving most of the screen visible
        'inset-x-0 bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] max-h-[45dvh] overflow-y-auto rounded-t-xl border-x-0',
        // wide screen: a card at the bottom right
        'md:inset-x-auto md:right-6 md:bottom-6 md:max-h-[calc(100dvh-3rem)] md:w-96 md:rounded-xl md:border-x',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-xs font-medium text-muted-foreground" data-testid="tour-progress">
            {t('tours.dialog.progress', { current: index + 1, total: cards.length })}
          </p>
          <h2
            id={titleId}
            ref={headingRef}
            tabIndex={-1}
            className="text-lg leading-tight font-semibold outline-none"
          >
            {title}
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="-mt-1 -mr-1 shrink-0"
          aria-label={t('tours.dialog.close')}
          onClick={onDismiss}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {t('tours.dialog.announce', { current: index + 1, total: cards.length, title })}
      </p>
      <div className="text-sm">
        <TourCardBody card={card} pwa={pwa} formal={formal} />
      </div>
      <div className="flex items-center justify-end gap-2">
        {/* Kept in place on the first card (aria-disabled), so focus is not lost on the way back. */}
        <Button
          type="button"
          variant="outline"
          aria-disabled={first || undefined}
          className={cn(first && 'opacity-50')}
          onClick={() => {
            if (!first) back();
          }}
        >
          {t('tours.dialog.back')}
        </Button>
        {/* One button for Напред and Готово, so focus stays on it up to the last card. */}
        <Button type="button" onClick={forward}>
          {last ? t('tours.dialog.done') : t('tours.dialog.next')}
        </Button>
      </div>
    </section>
  );
}
