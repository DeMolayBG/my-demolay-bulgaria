import { describe, expect, it } from 'vitest';

import { prepareSubmitFile, submitFileTypeOf, submitMaxBytes } from './submitForm';

describe('submit form rules', () => {
  it('accepts the member types and refuses svg and zip', () => {
    expect(submitFileTypeOf('a.PDF')).toBe('pdf');
    expect(submitFileTypeOf('a.jpeg')).toBe('jpg');
    expect(submitFileTypeOf('a.webp')).toBe('webp');
    expect(submitFileTypeOf('a.mp4')).toBe('mp4');
    expect(submitFileTypeOf('a.svg')).toBeNull();
    expect(submitFileTypeOf('a.zip')).toBeNull();
    expect(submitFileTypeOf('noextension')).toBeNull();
  });

  it('reads the limits of Decision 4', () => {
    expect(submitMaxBytes('pdf')).toBe(25 * 1024 * 1024);
    expect(submitMaxBytes('png')).toBe(10 * 1024 * 1024);
    expect(submitMaxBytes('mp4')).toBe(50 * 1024 * 1024);
  });

  it('refuses a wrong type or an oversized document before any upload', async () => {
    await expect(prepareSubmitFile(new File(['x'], 'a.svg'))).resolves.toEqual({
      ok: false,
      errorKey: 'libraryDb.errors.typeNotAllowed',
    });
    const big = new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'a.pdf');
    await expect(prepareSubmitFile(big)).resolves.toEqual({
      ok: false,
      errorKey: 'libraryDb.errors.tooLarge',
    });
    const doc = new File(['hello'], 'a.txt');
    await expect(prepareSubmitFile(doc)).resolves.toEqual({ ok: true, file: doc });
  });
});
