import { describe, expect, it, vi } from 'vitest';

import {
  FICTIONAL_CAMERA_MAKE,
  FICTIONAL_CAMERA_MODEL,
  FICTIONAL_ISO6709,
  ascii,
  blobBytes,
  includesText,
} from '@/test/fixtures/binary';
import { mp4WithLocation } from '@/test/fixtures/mp4WithLocation';

import { scrubVideoLocation } from './videoScrub';

const XYZ = '\u00a9xyz';

/** Byte equality without a deep diff (which is slow on 50 MiB). */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function hasBoxType(bytes: Uint8Array, type: string): boolean {
  return includesText(bytes, type);
}

describe('scrubVideoLocation', () => {
  it.each([
    ['mdat before moov', false],
    ['moov before mdat', true],
  ])(
    'removes ©xyz, loci, the camera tags and every Apple item in place (%s)',
    async (_label, moovFirst) => {
      const fixture = mp4WithLocation({ moovFirst });
      const before = await blobBytes(fixture.blob);
      // The fixture does carry the location on the way in.
      expect(includesText(before, FICTIONAL_ISO6709)).toBe(true);
      expect(hasBoxType(before, XYZ)).toBe(true);
      expect(hasBoxType(before, 'loci')).toBe(true);

      const result = await scrubVideoLocation(fixture.blob);
      if (!result.ok) throw new Error(`refused: ${result.reason}`);
      expect(result.removed).toBe(fixture.locations);
      const after = await blobBytes(result.blob);
      expect(after.length).toBe(before.length);
      expect(result.blob.type).toBe('video/mp4');
      expect(includesText(after, FICTIONAL_ISO6709)).toBe(false);
      expect(hasBoxType(after, XYZ)).toBe(false);
      expect(hasBoxType(after, 'loci')).toBe(false);
      expect(includesText(after, 'Null Island')).toBe(false);
      // The media data is byte for byte the same, and so is everything outside moov.
      const { start, size } = fixture.mdat;
      expect(after.subarray(start, start + size)).toEqual(before.subarray(start, start + size));
      const moovEnd = fixture.moov.start + fixture.moov.size;
      expect(after.subarray(0, fixture.moov.start)).toEqual(before.subarray(0, fixture.moov.start));
      expect(after.subarray(moovEnd)).toEqual(before.subarray(moovEnd));
      // The camera is gone too (owner answer 2026-12-28): make, model and software.
      expect(includesText(before, FICTIONAL_CAMERA_MAKE)).toBe(true);
      expect(includesText(after, FICTIONAL_CAMERA_MAKE)).toBe(false);
      expect(includesText(after, FICTIONAL_CAMERA_MODEL)).toBe(false);
      expect(includesText(after, 'Fictional OS')).toBe(false);
      expect(includesText(after, 'com.apple.quicktime')).toBe(false);
      expect(hasBoxType(after, 'udta')).toBe(false);
    },
  );

  it('removes the camera tags of a video with no location', async () => {
    const fixture = mp4WithLocation({ location: false });
    const result = await scrubVideoLocation(fixture.blob);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    expect(result.removed).toBe(2);
    const after = await blobBytes(result.blob);
    expect(includesText(after, FICTIONAL_CAMERA_MAKE)).toBe(false);
    expect(includesText(after, FICTIONAL_CAMERA_MODEL)).toBe(false);
  });

  it('removes an XMP uuid box', async () => {
    const fixture = mp4WithLocation({ metadata: false });
    const xmp = ascii(
      `<x:xmpmeta xmlns:x="adobe:ns:meta/"><tiff:Make>${FICTIONAL_CAMERA_MAKE}</tiff:Make></x:xmpmeta>`,
    );
    const userType = new Uint8Array([
      0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf,
      0xac,
    ]);
    const uuid = new Uint8Array(8 + 16 + xmp.length);
    new DataView(uuid.buffer).setUint32(0, uuid.length);
    uuid.set(ascii('uuid'), 4);
    uuid.set(userType, 8);
    uuid.set(xmp, 24);
    const blob = new Blob([fixture.blob, uuid], { type: 'video/mp4' });
    const result = await scrubVideoLocation(blob);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    expect(result.removed).toBe(1);
    expect(result.blob.size).toBe(blob.size);
    expect(includesText(await blobBytes(result.blob), FICTIONAL_CAMERA_MAKE)).toBe(false);
  });

  it('passes a video with no metadata unchanged in content', async () => {
    const fixture = mp4WithLocation({ metadata: false });
    const result = await scrubVideoLocation(fixture.blob);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    expect(result.removed).toBe(0);
    expect(await blobBytes(result.blob)).toEqual(await blobBytes(fixture.blob));
  });

  it.each(['gpmd', 'mebx', 'text'] as const)(
    'drops a %s timed-metadata track and zeroes its samples in place',
    async (timedMetadata) => {
      const fixture = mp4WithLocation({ timedMetadata, moovFirst: true });
      const before = await blobBytes(fixture.blob);
      const sample = fixture.timedSample!;
      expect(includesText(before.subarray(sample.start), FICTIONAL_ISO6709)).toBe(true);

      const result = await scrubVideoLocation(fixture.blob);
      if (!result.ok) throw new Error(`refused: ${result.reason}`);
      expect(result.droppedTracks).toBe(1);
      expect(result.removed).toBe(fixture.locations + 1);
      const after = await blobBytes(result.blob);
      expect(after.length).toBe(before.length);
      expect(includesText(after, FICTIONAL_ISO6709)).toBe(false);
      expect(hasBoxType(after, timedMetadata)).toBe(false);
      expect(after.subarray(sample.start, sample.start + sample.size).every((b) => b === 0)).toBe(
        true,
      );
      // The video's media bytes before the timed sample are untouched.
      const mediaStart = fixture.mdat.start + 8;
      expect(after.subarray(mediaStart, sample.start)).toEqual(
        before.subarray(mediaStart, sample.start),
      );
    },
  );

  it('refuses a position it cannot remove (an ISO 6709 string in an unknown box)', async () => {
    const fixture = mp4WithLocation({ metadata: false });
    const stray = ascii(`....${FICTIONAL_ISO6709}`);
    const uuid = new Uint8Array(8 + stray.length);
    new DataView(uuid.buffer).setUint32(0, uuid.length);
    uuid.set(ascii('uuid'), 4);
    uuid.set(stray, 8);
    const blob = new Blob([fixture.blob, uuid], { type: 'video/mp4' });
    expect(await scrubVideoLocation(blob)).toEqual({ ok: false, reason: 'cannotVerify' });
  });

  it('refuses a truncated file and a file that is not an MP4 as unsupported', async () => {
    const fixture = mp4WithLocation();
    const truncated = fixture.blob.slice(0, fixture.moov.start + 40, 'video/mp4');
    expect(await scrubVideoLocation(truncated)).toEqual({ ok: false, reason: 'unsupported' });
    const text = new Blob(['This is not a video at all, just text.'], { type: 'video/mp4' });
    expect(await scrubVideoLocation(text)).toEqual({ ok: false, reason: 'unsupported' });
    expect(await scrubVideoLocation(new Blob([]))).toEqual({ ok: false, reason: 'unsupported' });
    const noMoov = fixture.blob.slice(0, fixture.moov.start, 'video/mp4');
    expect(await scrubVideoLocation(noMoov)).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('leaves a QuickTime .mov with HEVC to the server (owner answer 2026-12-28)', async () => {
    const fixture = mp4WithLocation({ brand: 'qt  ', codec: 'hvc1' });
    expect(await scrubVideoLocation(fixture.blob)).toEqual({ ok: false, reason: 'serverOnly' });
    const result = await scrubVideoLocation(fixture.blob, { hevc: true });
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    expect(result.removed).toBe(fixture.locations);
    expect(includesText(await blobBytes(result.blob), FICTIONAL_ISO6709)).toBe(false);
  });

  it('accepts a QuickTime .mov with H.264 and removes its location', async () => {
    const fixture = mp4WithLocation({ brand: 'qt  ' });
    const result = await scrubVideoLocation(fixture.blob);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    expect(result.removed).toBe(fixture.locations);
    expect(result.blob.type).toBe('video/quicktime');
  });

  it('processes a 50 MiB file reading only box headers and the moov box', async () => {
    const fixture = mp4WithLocation({ mdatSize: 50 * 1024 * 1024 });
    // Calls through to the real method and records which blob each read was made on.
    const spy = vi.spyOn(Blob.prototype, 'arrayBuffer');
    const result = await scrubVideoLocation(fixture.blob);
    const sizes = (spy.mock.contexts as Blob[]).map((blob) => blob.size);
    spy.mockRestore();
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    expect(result.removed).toBe(fixture.locations);
    expect(sizes.length).toBeGreaterThan(0);
    // The largest read is the moov box itself (header included); never the media data.
    expect(Math.max(...sizes)).toBeLessThanOrEqual(16 + fixture.moov.size);
    expect(result.blob.size).toBe(fixture.blob.size);
    const { start, size } = fixture.mdat;
    const before = new Uint8Array(await fixture.blob.slice(start, start + size).arrayBuffer());
    const after = new Uint8Array(await result.blob.slice(start, start + size).arrayBuffer());
    expect(sameBytes(after, before)).toBe(true);
  });
});
