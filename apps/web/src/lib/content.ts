/**
 * The text of the pages written in files: `content/{page}.{bg,en}.md` (docs/milestones/M5.md, M5.4).
 *
 * A file is front matter (`title`, `description`, `status`, `reviewedOn`, `sources`) and a small part
 * of Markdown: `## Title {#id}` for a section, `### Title` for an item of it, paragraphs, `- ` lists
 * and `[links](/bg/join)`. Text is only ever rendered as text.
 *
 * `scripts/check-web-content.mjs` imports this file with plain Node, so it imports nothing at runtime
 * but Node's own modules.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Lang } from './routes';

export const CONTENT_PAGES = [
  'home',
  'about',
  'programmes',
  'charity',
  'donate',
  'parents',
  'privacy',
] as const;
export type ContentPage = (typeof CONTENT_PAGES)[number];

export type ContentStatus = 'draft' | 'approved';

/** One line of `sources`: `12, 21 | where it is from`, or just where the text is from. */
export interface ContentSource {
  figures: string[];
  source: string;
}

export type Inline = string | { text: string; href: string };
export type Block = { kind: 'paragraph'; text: Inline[] } | { kind: 'list'; items: Inline[][] };
export interface ContentItem {
  title: string;
  blocks: Block[];
}
export interface ContentSection {
  id: string;
  title: string;
  blocks: Block[];
  items: ContentItem[];
}
export interface PageContent {
  title: string;
  description: string;
  status: ContentStatus;
  reviewedOn: string;
  sources: ContentSource[];
  /** The text before the first section. */
  lead: Block[];
  sections: ContentSection[];
}

/** A source that the owner has not given yet; the gate treats it as a missing one. */
export const PENDING = 'pending';

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
/** A number, with groups of thousands: `1919`, `12`, `20 000`, `20,000`. */
const FIGURE = /\d+(?:[ \u00a0,]\d{3}(?!\d))*/g;

const normaliseFigure = (figure: string) => figure.replace(/[^\d]/g, '');

function inline(text: string, fail: (why: string) => never): Inline[] {
  const parts: Inline[] = [];
  let end = 0;
  for (const match of text.matchAll(LINK)) {
    const [whole, label = '', href = ''] = match;
    if (!/^(\/(?!\/)|https:\/\/)/.test(href)) fail(`a link must start with / or https://`);
    if (match.index > end) parts.push(text.slice(end, match.index));
    parts.push({ text: label, href });
    end = match.index + whole.length;
  }
  if (end < text.length) parts.push(text.slice(end));
  return parts;
}

function frontMatter(lines: string[], fail: (why: string) => never) {
  if (lines[0] !== '---') fail('no front matter');
  const end = lines.indexOf('---', 1);
  if (end === -1) fail('front matter is not closed');
  const values: Record<string, string> = {};
  const sources: ContentSource[] = [];
  let inSources = false;
  for (const line of lines.slice(1, end)) {
    if (inSources && line.startsWith('  - ')) {
      const entry = line.slice(4);
      const bar = entry.indexOf(' | ');
      const figures = bar === -1 ? [] : entry.slice(0, bar).split(', ').map(normaliseFigure);
      const source = (bar === -1 ? entry : entry.slice(bar + 3)).trim();
      if (!source) fail('a source line is empty');
      sources.push({ figures, source });
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 1) fail('a front matter line is not `key: value`');
    const key = line.slice(0, colon);
    inSources = key === 'sources';
    values[key] = line.slice(colon + 1).trim();
  }
  for (const key of ['title', 'description', 'status', 'reviewedOn'])
    if (!values[key]) fail(`\`${key}\` is missing`);
  if (!('sources' in values)) fail('`sources` is missing');
  const { title = '', description = '', status = '', reviewedOn = '' } = values;
  if (status !== 'draft' && status !== 'approved') fail('`status` is `draft` or `approved`');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewedOn)) fail('`reviewedOn` is a date, YYYY-MM-DD');
  return {
    head: {
      title,
      description,
      status: status === 'approved' ? ('approved' as const) : ('draft' as const),
      reviewedOn,
      sources,
    },
    body: lines.slice(end + 1),
  };
}

/** `name` is used in error messages only. */
export function parseContent(text: string, name: string): PageContent {
  const fail = (why: string): never => {
    throw new Error(`${name}: ${why}`);
  };
  const { head, body } = frontMatter(text.replace(/\r\n?/g, '\n').split('\n'), fail);
  const content: PageContent = { ...head, lead: [], sections: [] };

  let blocks = content.lead;
  let section: ContentSection | undefined;
  let paragraph: string[] = [];
  let list: Inline[][] | undefined;
  const flush = () => {
    if (paragraph.length)
      blocks.push({ kind: 'paragraph', text: inline(paragraph.join(' '), fail) });
    paragraph = [];
    list = undefined;
  };

  for (const line of body) {
    if (line.startsWith('## ')) {
      flush();
      const match = /^## (.+?) \{#([a-z]+)\}$/.exec(line) ?? fail('a section is `## Title {#id}`');
      const [, title = '', id = ''] = match;
      if (content.sections.some((s) => s.id === id)) fail(`section \`${id}\` is there twice`);
      section = { id, title, blocks: [], items: [] };
      content.sections.push(section);
      blocks = section.blocks;
    } else if (line.startsWith('### ')) {
      flush();
      const item: ContentItem = { title: line.slice(4).trim(), blocks: [] };
      (section ?? fail('`###` needs a section above it')).items.push(item);
      blocks = item.blocks;
    } else if (line.startsWith('#')) {
      fail('only `##` and `###` headings');
    } else if (line.startsWith('- ')) {
      if (!list) {
        flush();
        list = [];
        blocks.push({ kind: 'list', items: list });
      }
      list.push(inline(line.slice(2).trim(), fail));
    } else if (!line.trim()) {
      flush();
    } else {
      if (list) flush();
      paragraph.push(line.trim());
    }
  }
  flush();
  return content;
}

/** Read from `content/` on each request. */
export function loadContent(page: ContentPage, lang: Lang): PageContent {
  const file = `${page}.${lang}.md`;
  return parseContent(readFileSync(path.join(process.cwd(), 'content', file), 'utf8'), file);
}

export function contentSection(content: PageContent, id: string): ContentSection {
  const section = content.sections.find((s) => s.id === id);
  if (!section) throw new Error(`Content section \`${id}\` is missing`);
  return section;
}

/** Every piece of text a reader sees. Addresses of links are not text. */
function visibleText(content: PageContent): string[] {
  const plain = (parts: Inline[]) =>
    parts.map((p) => (typeof p === 'string' ? p : p.text)).join('');
  const ofBlocks = (blocks: Block[]) =>
    blocks.flatMap((b) => (b.kind === 'paragraph' ? [plain(b.text)] : b.items.map(plain)));
  return [
    content.title,
    content.description,
    ...ofBlocks(content.lead),
    ...content.sections.flatMap((s) => [
      s.title,
      ...ofBlocks(s.blocks),
      ...s.items.flatMap((i) => [i.title, ...ofBlocks(i.blocks)]),
    ]),
  ];
}

/** The figures and dates of a page without a source: none listed, or listed as `pending`. */
export function unsourcedFigures(content: PageContent): { missing: string[]; pending: string[] } {
  const figures = new Set(
    visibleText(content).flatMap((text) => [...text.matchAll(FIGURE)].map((m) => m[0])),
  );
  const missing: string[] = [];
  const pending: string[] = [];
  for (const figure of new Set([...figures].map(normaliseFigure))) {
    const listed = content.sources.filter((s) => s.figures.includes(figure));
    if (listed.length === 0) missing.push(figure);
    else if (listed.every((s) => s.source === PENDING)) pending.push(figure);
  }
  return { missing, pending };
}
