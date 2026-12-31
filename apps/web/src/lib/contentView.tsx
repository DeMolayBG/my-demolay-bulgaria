/** How the text of a content file is drawn. Elements only, never HTML. */
import { Notice } from '@web/components/blocks/Notice';
import { dictionary } from '@web/i18n';

import type { Block, Inline, PageContent } from './content';
import { webEnv } from './env';
import type { Lang } from './routes';

function inline(parts: Inline[]) {
  return parts.map((part, index) =>
    typeof part === 'string' ? (
      part
    ) : (
      <a
        key={index}
        href={part.href}
        className="font-bold text-primary underline underline-offset-4"
      >
        {part.text}
      </a>
    ),
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((block, index) =>
    block.kind === 'paragraph' ? (
      <p key={index}>{inline(block.text)}</p>
    ) : (
      <ul key={index}>
        {block.items.map((item, i) => (
          <li key={i}>{inline(item)}</li>
        ))}
      </ul>
    ),
  );
}

/** The first paragraph before the first section, for the hero. */
export function leadText(content: PageContent) {
  const first = content.lead[0];
  return first?.kind === 'paragraph' ? inline(first.text) : undefined;
}

/** On staging, a page whose text nobody has approved yet says so. */
export function DraftBar({ lang, content }: { lang: Lang; content: PageContent }) {
  if (content.status !== 'draft' || webEnv().WEB_ENV !== 'staging') return null;
  return <Notice tone="draft" title={dictionary(lang).common.draft} />;
}

/** The paragraph of a call to action, which takes a plain string. */
export function ctaText(blocks: Block[]): string | undefined {
  const first = blocks[0];
  return first?.kind === 'paragraph'
    ? first.text.map((p) => (typeof p === 'string' ? p : p.text)).join('')
    : undefined;
}
