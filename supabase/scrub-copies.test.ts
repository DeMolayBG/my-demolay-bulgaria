import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * M2g.7: the image-scrub function runs the same video patch and the same metadata sniffer as the app
 * (M2g.2). Deno cannot import from apps/member, so the two modules are copied; this keeps them equal.
 */
const root = path.join(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const withoutFirstLine = (text: string) => text.slice(text.indexOf('\n') + 1);

describe('the scrubber copies of image-scrub', () => {
  it.each([
    ['supabase/functions/image-scrub/video.ts', 'apps/member/src/lib/videoScrub.ts'],
    ['supabase/functions/image-scrub/sniff.ts', 'apps/member/src/lib/imageScrub.sniff.ts'],
  ])('%s equals %s', (copy, source) => {
    expect(withoutFirstLine(read(copy))).toBe(read(source));
  });
});
