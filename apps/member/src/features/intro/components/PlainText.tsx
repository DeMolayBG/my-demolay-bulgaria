import { Fragment } from 'react';

import { cn } from '@/lib/utils';

import { plainTextBlocks } from '../plainText';

export function PlainText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {plainTextBlocks(text).map((block, index) => (
        <Fragment key={index}>
          {block.kind === 'p' ? (
            <p>{block.text}</p>
          ) : (
            <ul className="list-disc space-y-1 ps-5">
              {block.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          )}
        </Fragment>
      ))}
    </div>
  );
}
