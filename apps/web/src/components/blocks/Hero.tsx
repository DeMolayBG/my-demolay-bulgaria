import Image, { type StaticImageData } from 'next/image';
import type { ReactNode } from 'react';

import { cn } from '@web/lib/cn';

import { SevenBars } from './SevenBars';

/**
 * The top of a page, with its only `h1`. `size="home"` is the large one of the home page. A picture is
 * decoration (a landmark, never a person) and lies under an Oxford Blue layer dark enough for white text.
 */
export function Hero({
  title,
  lead,
  actions,
  image,
  size = 'page',
}: {
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
  image?: StaticImageData | string;
  size?: 'page' | 'home';
}) {
  return (
    <div className="relative isolate overflow-hidden bg-brand-oxford text-white only:grow [&_:focus-visible]:outline-gold">
      {image ? (
        <>
          <Image src={image} alt="" fill priority sizes="100vw" className="-z-20 object-cover" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-brand-oxford-shade/80" />
        </>
      ) : null}
      <div
        className={cn(
          'mx-auto max-w-[72rem] px-4 sm:px-6',
          size === 'home' ? 'py-20 md:py-32' : 'py-12 md:py-16',
        )}
      >
        <SevenBars className="mb-6" />
        <h1
          className={cn(
            'font-display break-words uppercase [&:lang(en)]:font-normal',
            // Bulgarian is set in Lato Black, much wider than Bebas Neue, and its words are long.
            size === 'home'
              ? 'max-w-[22ch] text-[clamp(2.6rem,7vw,4.4rem)] [&:lang(bg)]:text-[clamp(1.55rem,6vw,3.6rem)]'
              : // 27ch and the small floor keep „Благотворителност“ in one piece on a phone.
                'max-w-[27ch] text-[clamp(2.4rem,5.5vw,3.6rem)] [&:lang(bg)]:text-[clamp(1.3rem,5.6vw,2.8rem)]',
            'leading-[1.1]',
          )}
        >
          {title}
        </h1>
        {lead ? <p className="mt-5 max-w-[34rem] text-lg leading-relaxed">{lead}</p> : null}
        {actions ? <div className="mt-8 flex flex-wrap gap-3">{actions}</div> : null}
      </div>
    </div>
  );
}
