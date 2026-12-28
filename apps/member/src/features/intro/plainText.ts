export type PlainTextBlock = { kind: 'p'; text: string } | { kind: 'ul'; items: string[] };

/**
 * Splits text an administrator typed into paragraphs and lists: a line that starts with "- " is a
 * list item, a blank line ends a paragraph. Never renders markup from the text.
 */
export function plainTextBlocks(text: string): PlainTextBlock[] {
  const blocks: PlainTextBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'p', text: paragraph.join(' ') });
    paragraph = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
    }
    const item = /^[-•]\s+(.*)$/.exec(line);
    if (item) {
      flush();
      const last = blocks.at(-1);
      if (last?.kind === 'ul') last.items.push(item[1] ?? '');
      else blocks.push({ kind: 'ul', items: [item[1] ?? ''] });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}
