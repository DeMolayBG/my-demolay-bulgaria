import type { ReactNode } from 'react';

/** Long text: paragraphs, headings, lists and links at a comfortable width. Takes elements, never HTML. */
export function Prose({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-[68ch] leading-[1.7] break-words [&_a]:font-bold [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-3xl [&_h3]:mt-8 [&_h3]:mb-2 [&_h3]:text-2xl [&_li]:mt-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:mt-4 [&_ul]:list-disc [&_ul]:pl-6 [&>*:first-child]:mt-0">
      {children}
    </div>
  );
}
