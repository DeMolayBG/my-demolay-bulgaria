import { describe, expect, it } from 'vitest';

import { FICTIONAL_CAMERA_MAKE, blobBytes, includesText } from '@/test/fixtures/binary';
import { mp4WithLocation } from '@/test/fixtures/mp4WithLocation';

import { prepareSubmitFile, submitFileTypeOf, submitMaxBytes } from './submitForm';

describe('submit form rules', () => {
  it('accepts the member types and refuses svg and zip', () => {
    expect(submitFileTypeOf('a.PDF')).toBe('pdf');
    expect(submitFileTypeOf('a.jpeg')).toBe('jpg');
    expect(submitFileTypeOf('a.webp')).toBe('webp');
    expect(submitFileTypeOf('a.mp4')).toBe('mp4');
    expect(submitFileTypeOf('IMG_0001.MOV')).toBe('mov');
    expect(submitFileTypeOf('a.svg')).toBeNull();
    expect(submitFileTypeOf('a.zip')).toBeNull();
    expect(submitFileTypeOf('noextension')).toBeNull();
  });

  it('reads the limits of Decision 4', () => {
    expect(submitMaxBytes('pdf')).toBe(25 * 1024 * 1024);
    expect(submitMaxBytes('png')).toBe(10 * 1024 * 1024);
    expect(submitMaxBytes('mp4')).toBe(50 * 1024 * 1024);
    expect(submitMaxBytes('mov')).toBe(50 * 1024 * 1024);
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

  it('cleans an H.264 .mov on the phone and sends an iPhone HEVC .mov unchanged for the server', async () => {
    const h264 = mp4WithLocation({ brand: 'qt  ' });
    const cleaned = await prepareSubmitFile(new File([h264.blob], 'IMG_0001.MOV'));
    if (!cleaned.ok) throw new Error(cleaned.errorKey);
    expect(cleaned.file.type).toBe('video/quicktime');
    expect(includesText(await blobBytes(cleaned.file), FICTIONAL_CAMERA_MAKE)).toBe(false);

    const hevc = mp4WithLocation({ brand: 'qt  ', codec: 'hvc1' });
    const raw = await prepareSubmitFile(new File([hevc.blob], 'IMG_0002.MOV'));
    if (!raw.ok) throw new Error(raw.errorKey);
    expect(raw.file.type).toBe('video/quicktime');
    expect(await blobBytes(raw.file)).toEqual(await blobBytes(hevc.blob));
  });
});
