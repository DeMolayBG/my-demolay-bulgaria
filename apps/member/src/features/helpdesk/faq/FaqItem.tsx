import { ChevronDownIcon } from 'lucide-react';
import { useId, useState } from 'react';

import type { FaqItem as FaqItemData, Locale } from '@/domain';
import { cn } from '@/lib/utils';

import { answerSegments } from './faqView';

export interface FaqItemProps {
  item: FaqItemData;
  lang: Locale;
  supportEmail: string;
}

/** One question as a disclosure (a button with aria-expanded); the answer in the page language only. */
export function FaqItem({ item, lang, supportEmail }: FaqItemProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border bg-card">
      <h3 className="m-0">
        <button
          type="button"
          id={`${id}-q`}
          aria-expanded={open}
          aria-controls={`${id}-a`}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-4 py-2 text-start text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span>{item.question[lang]}</span>
          <ChevronDownIcon
            aria-hidden="true"
            className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')}
          />
        </button>
      </h3>
      <div
        id={`${id}-a`}
        role="region"
        aria-labelledby={`${id}-q`}
        hidden={!open}
        className="px-4 pb-3 text-sm leading-relaxed whitespace-pre-line"
      >
        {answerSegments(item.answer[lang], supportEmail).map((segment, index) =>
          segment.kind === 'email' ? (
            <a key={index} href={`mailto:${segment.text}`} className="text-primary underline">
              {segment.text}
            </a>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
      </div>
    </div>
  );
}
