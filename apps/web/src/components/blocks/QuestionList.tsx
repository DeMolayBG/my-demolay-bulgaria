import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';

/** Questions that open to their answers. Native `details`, so it works without JavaScript. */
export function QuestionList({ items }: { items: { question: string; answer: ReactNode }[] }) {
  return (
    <div className="border-t border-border">
      {items.map(({ question, answer }) => (
        <details key={question} className="group border-b border-border">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-heading text-xl font-bold [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 break-words">{question}</span>
            <Plus aria-hidden className="size-5 shrink-0 group-open:rotate-45" />
          </summary>
          <div className="max-w-[68ch] pb-5 leading-[1.7]">{answer}</div>
        </details>
      ))}
    </div>
  );
}
