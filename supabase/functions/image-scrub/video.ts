// A copy of apps/member/src/lib/videoScrub.ts (M2g.2), kept equal by supabase/scrub-copies.test.ts.
/**
 * The video metadata scrubber (M2g.2): removes the place where an MP4 was filmed, and every tag that
 * names the camera or the person (owner answer 2026-12-28: make, model, software, dates and the rest),
 * before it leaves the phone. Like the image scrubber it is the first line of defence and is not
 * trusted: the server repeats the same patch (M2g.7). It reads nothing but the given file and makes
 * no network call.
 *
 * It works in place and keeps the size, with no transcoding:
 * - the box tree is read with `Blob.slice`, box headers only, plus the small non-media boxes
 *   (`moov` and its siblings); `mdat` is never read;
 * - every user-data box (`udta`, with `©mak`, `©mod`, `©swr`, `©day`, `©xyz`, `XMP_`...), every
 *   metadata box (`meta`, with the Apple `com.apple.quicktime.*` items), every XMP `uuid` box and
 *   every `loci` box, anywhere in the tree, is renamed to `free` and its payload zeroed. None of
 *   them is needed to play the video. The creation times of `mvhd`, `tkhd` and `mdhd` stay;
 * - every track that is neither video nor sound (its `mdia/hdlr` is not `vide` or `soun`) is
 *   dropped: the timed metadata of an iPhone (`mebx`, which can carry the position), of a GoPro
 *   (`gpmd`, GPS telemetry), subtitles, chapters, timecode and the like. Its `trak` is renamed to
 *   `free` and zeroed, and its samples in `mdat`, found from its own sample tables, are overwritten
 *   with zeros without being read. A reference to it from a kept track (`tref`) is blanked too. The
 *   samples of the kept tracks and their offsets do not move, and neither does the display matrix
 *   of `tkhd`, so a portrait video stays upright;
 * - the result is a `Blob` of the unchanged slices plus the patched boxes and zeroed ranges, so no
 *   size or offset moves and the sample tables stay valid;
 * - the whole tree is then read again from the result and verified: no metadata box left, no ISO
 *   6709 string (`+dd.dd-ddd.dd`), no XMP packet, nothing but video and sound tracks, no
 *   timed-metadata sample entry, no reference to a dropped track, and the dropped samples read back
 *   as zeros. Anything that cannot be proven clean is refused (`cannotVerify`), not stored: sample
 *   tables that do not add up, dropped samples outside `mdat` or shared with a kept track, or a
 *   fragmented file with a track to drop.
 *
 * A QuickTime file with HEVC (an iPhone video) is cleaned on the server, not on the phone (owner
 * answer 2026-12-28): the phone gets `serverOnly` and sends the file unchanged; the server calls
 * this with `{ hevc: true }`.
 */

export type VideoScrubReason = 'unsupported' | 'cannotVerify' | 'tooLarge' | 'serverOnly';

export type VideoScrubResult =
  | {
      ok: true;
      blob: Blob;
      /** Metadata boxes blanked plus tracks dropped. */
      removed: number;
      /** Tracks dropped because they are neither video nor sound. */
      droppedTracks: number;
    }
  | { ok: false; reason: VideoScrubReason };

/** The largest non-media box read into memory (`moov` of a long video is a few MiB at most). */
export const VIDEO_MAX_BOX_READ = 16 * 1024 * 1024;
/** The most media bytes of dropped tracks overwritten with zeros (timed metadata is small). */
export const VIDEO_MAX_DROPPED_BYTES = 16 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 4096;
const MAX_DEPTH = 32;

/** Boxes blanked whole wherever they are: user data, metadata, location. */
const METADATA_BOXES = new Set(['udta', 'meta', 'loci', '\u00a9xyz', 'XMP_']);
/** The user type of an XMP `uuid` box. */
const XMP_UUID = 'be7acfcb97a942e89c71999491e3afac';
/** The only track handlers kept. */
const KEPT_HANDLERS = new Set(['vide', 'soun']);
/** Sample entries of timed metadata, timed text and timecode; none may be left after the scrub. */
const TIMED_METADATA = new Set([
  'mebx',
  'gpmd',
  'text',
  'tx3g',
  'wvtt',
  'stpp',
  'c608',
  'camm',
  'fdsc',
  'mett',
  'metx',
  'urim',
  'tmcd',
]);
const HEVC = new Set(['hvc1', 'hev1']);
/** Media payload, never read. */
const MEDIA = new Set(['mdat']);
const CONTAINERS = new Set([
  'moov',
  'trak',
  'mdia',
  'minf',
  'stbl',
  'edts',
  'dinf',
  'mvex',
  'moof',
  'traf',
]);
const SAMPLE_TABLES = new Set(['stsc', 'stsz', 'stz2', 'stco', 'co64']);
const ISO6709 = /[+-]\d{2}\.\d+[+-]\d{3}\.\d+/;
const XMP_PACKET = /<x:xmpmeta|xmlns:exif=|GPS(Latitude|Longitude|Coordinates)/;

/** The file is not a box tree this module can read. */
class Unsupported extends Error {}
/** The file is readable but cannot be proven clean. */
class Unverifiable extends Error {}
/** The dropped tracks hold more media than this module zeroes. */
class TooLarge extends Error {}

interface Box {
  type: string;
  /** Offsets of the whole box (header included), relative to its buffer or file. */
  start: number;
  end: number;
  header: number;
}

/** A byte range `[start, end)` of the file. */
type Range = readonly [number, number];

function fourcc(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(
    bytes[at] ?? 0,
    bytes[at + 1] ?? 0,
    bytes[at + 2] ?? 0,
    bytes[at + 3] ?? 0,
  );
}

function u32(bytes: Uint8Array, at: number): number {
  return (
    (((bytes[at] ?? 0) << 24) |
      ((bytes[at + 1] ?? 0) << 16) |
      ((bytes[at + 2] ?? 0) << 8) |
      (bytes[at + 3] ?? 0)) >>>
    0
  );
}

function u64(bytes: Uint8Array, at: number): number {
  const high = u32(bytes, at);
  // Beyond 2^53 a number loses precision; no phone video is that large.
  if (high >= 0x200000) throw new Unsupported();
  return high * 0x1_0000_0000 + u32(bytes, at + 4);
}

function validType(type: string): boolean {
  for (let i = 0; i < 4; i += 1) {
    const code = type.charCodeAt(i);
    if (!((code >= 0x20 && code <= 0x7e) || code === 0xa9)) return false;
  }
  return true;
}

/** One box header at `at`, within `[at, limit)`. `headBytes` must hold at least 16 bytes when available. */
function parseHeader(
  headBytes: Uint8Array,
  offsetInHead: number,
  at: number,
  limit: number,
  anyType = false,
): Box {
  const left = limit - at;
  if (left < 8) throw new Unsupported();
  let size = u32(headBytes, offsetInHead);
  const type = fourcc(headBytes, offsetInHead + 4);
  let header = 8;
  if (size === 1) {
    if (left < 16) throw new Unsupported();
    size = u64(headBytes, offsetInHead + 8);
    header = 16;
  } else if (size === 0) {
    size = left;
  }
  if ((!anyType && !validType(type)) || size < header || at + size > limit) throw new Unsupported();
  return { type, start: at, end: at + size, header };
}

async function read(blob: Blob, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

/** The top-level boxes, from their headers only. */
async function topLevel(blob: Blob): Promise<Box[]> {
  const boxes: Box[] = [];
  let offset = 0;
  while (offset < blob.size) {
    if (boxes.length >= MAX_TOP_LEVEL_BOXES) throw new Unsupported();
    const head = await read(blob, offset, Math.min(blob.size, offset + 16));
    const box = parseHeader(head, 0, offset, blob.size);
    boxes.push(box);
    offset = box.end;
  }
  if (boxes[0]?.type !== 'ftyp') throw new Unsupported();
  return boxes;
}

/** The child boxes of `[start, end)` in an in-memory buffer. */
/** `anyType` for `ilst`, whose item types are key indexes rather than four characters. */
function children(bytes: Uint8Array, start: number, end: number, anyType = false): Box[] {
  const out: Box[] = [];
  let offset = start;
  while (offset < end) {
    // QuickTime may end a list with a 32-bit zero.
    if (end - offset < 8 && bytes.subarray(offset, end).every((byte) => byte === 0)) break;
    const box = parseHeader(bytes, offset, offset, end, anyType);
    out.push(box);
    offset = box.end;
  }
  return out;
}

/** One `trak`, with what the scrubber needs to keep or drop it. */
interface Track {
  box: Box;
  /** Handler types of `mdia/hdlr` (not the data handler a QuickTime `minf/hdlr` names). */
  handlers: string[];
  sampleEntries: string[];
  /** From `tkhd`; null when the track has none. */
  id: number | null;
  tables: Map<string, Box>;
  /** The reference boxes inside `tref` (`cdsc`, `chap`, `tmcd`...). */
  references: Box[];
}

interface Findings {
  /** Metadata boxes to blank. */
  locations: Box[];
  sampleEntries: string[];
  tracks: Track[];
  /** A movie extends box or a movie fragment: samples described outside `stbl`. */
  fragmented: boolean;
}

function hex(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i += 1) out += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  return out;
}

function visit(
  bytes: Uint8Array,
  box: Box,
  found: Findings,
  depth: number,
  parent: string,
  track: Track | null,
): void {
  if (depth > MAX_DEPTH) throw new Unsupported();
  if (box.type === 'mvex' || box.type === 'moof') found.fragmented = true;
  const body = box.start + box.header;
  if (METADATA_BOXES.has(box.type)) {
    found.locations.push(box);
  } else if (box.type === 'uuid' && hex(bytes, body, body + 16) === XMP_UUID) {
    found.locations.push(box);
  } else if (box.type === 'stsd') {
    // A full box, then a 32-bit entry count, then one box per sample entry.
    for (const entry of children(bytes, body + 8, box.end)) {
      found.sampleEntries.push(entry.type);
      track?.sampleEntries.push(entry.type);
    }
  } else if (track && box.type === 'hdlr' && parent === 'mdia') {
    // Version and flags, pre-defined, then the handler type.
    if (box.end - body < 12) throw new Unsupported();
    track.handlers.push(fourcc(bytes, body + 8));
  } else if (track && box.type === 'tkhd' && parent === 'trak') {
    // Version 1 has 64-bit creation and modification times before the track ID.
    const at = body + (bytes[body] === 1 ? 20 : 12);
    if (at + 4 > box.end) throw new Unsupported();
    track.id = u32(bytes, at);
  } else if (track && box.type === 'tref' && parent === 'trak') {
    track.references.push(...children(bytes, body, box.end));
  } else if (track && SAMPLE_TABLES.has(box.type) && parent === 'stbl') {
    if (track.tables.has(box.type)) throw new Unverifiable();
    track.tables.set(box.type, box);
  } else if (CONTAINERS.has(box.type)) {
    let inner = track;
    if (box.type === 'trak') {
      // A track inside a track, or outside `moov`, is not a box tree this module knows.
      if (track || parent !== 'moov') throw new Unsupported();
      inner = { box, handlers: [], sampleEntries: [], id: null, tables: new Map(), references: [] };
      found.tracks.push(inner);
    }
    for (const child of children(bytes, body, box.end)) {
      visit(bytes, child, found, depth + 1, box.type, inner);
    }
  }
}

/** Walks one top-level box held in `bytes` (offset 0). */
function analyse(bytes: Uint8Array, top: Box): Findings {
  const found: Findings = { locations: [], sampleEntries: [], tracks: [], fragmented: false };
  const root = { type: top.type, start: 0, end: bytes.length, header: top.header };
  visit(bytes, root, found, 0, '', null);
  return found;
}

/** The first byte after the version and flags of a full box, and the end of the box. */
function fullBoxBody(box: Box): { at: number; end: number } {
  const at = box.start + box.header + 4;
  if (at > box.end) throw new Unverifiable();
  return { at, end: box.end };
}

/** `count` entries of `size` bytes from `at` must fit before `end`. */
function fits(at: number, count: number, size: number, end: number): void {
  if (at + count * size > end) throw new Unverifiable();
}

/**
 * The file ranges a track's samples occupy, one per chunk, from its sample tables (`stsc`, `stsz` or
 * `stz2`, `stco` or `co64`). Tables that are missing, doubled or do not add up are `Unverifiable`.
 */
function sampleRanges(bytes: Uint8Array, track: Track): Range[] {
  const stsc = track.tables.get('stsc');
  const stsz = track.tables.get('stsz');
  const stz2 = track.tables.get('stz2');
  const stco = track.tables.get('stco');
  const co64 = track.tables.get('co64');
  const offsets = stco ?? co64;
  if (!stsc || !offsets || (stsz && stz2) || (stco && co64)) throw new Unverifiable();

  const chunks = fullBoxBody(offsets);
  fits(chunks.at, 1, 4, chunks.end);
  const chunkCount = u32(bytes, chunks.at);
  fits(chunks.at + 4, chunkCount, stco ? 4 : 8, chunks.end);
  const chunkOffset = (index: number) =>
    stco ? u32(bytes, chunks.at + 4 + index * 4) : u64(bytes, chunks.at + 4 + index * 8);

  let sampleCount: number;
  let sizeOf: (index: number) => number;
  /** Set when every sample has this size: a chunk is sized without a loop over its samples. */
  let fixed = 0;
  if (stsz) {
    const { at, end } = fullBoxBody(stsz);
    fits(at, 2, 4, end);
    fixed = u32(bytes, at);
    sampleCount = u32(bytes, at + 4);
    if (fixed === 0) fits(at + 8, sampleCount, 4, end);
    sizeOf = (index) => u32(bytes, at + 8 + index * 4);
  } else if (stz2) {
    const { at, end } = fullBoxBody(stz2);
    fits(at, 2, 4, end);
    const field = bytes[at + 3] ?? 0;
    sampleCount = u32(bytes, at + 4);
    const table = at + 8;
    if (field === 4) {
      fits(table, Math.ceil(sampleCount / 2), 1, end);
      sizeOf = (index) => ((bytes[table + (index >> 1)] ?? 0) >> (index % 2 ? 0 : 4)) & 0x0f;
    } else if (field === 8) {
      fits(table, sampleCount, 1, end);
      sizeOf = (index) => bytes[table + index] ?? 0;
    } else if (field === 16) {
      fits(table, sampleCount, 2, end);
      sizeOf = (index) =>
        ((bytes[table + index * 2] ?? 0) << 8) | (bytes[table + index * 2 + 1] ?? 0);
    } else {
      throw new Unverifiable();
    }
  } else {
    throw new Unverifiable();
  }

  const runs = fullBoxBody(stsc);
  fits(runs.at, 1, 4, runs.end);
  const runCount = u32(bytes, runs.at);
  fits(runs.at + 4, runCount, 12, runs.end);
  const ranges: Range[] = [];
  let sample = 0;
  for (let run = 0; run < runCount; run += 1) {
    const entry = runs.at + 4 + run * 12;
    const first = u32(bytes, entry);
    const perChunk = u32(bytes, entry + 4);
    const next = run + 1 < runCount ? u32(bytes, entry + 12) : chunkCount + 1;
    if (
      (run === 0 && first !== 1) ||
      next <= first ||
      first > chunkCount ||
      next > chunkCount + 1
    ) {
      throw new Unverifiable();
    }
    for (let chunk = first; chunk < next; chunk += 1) {
      if (sample + perChunk > sampleCount) throw new Unverifiable();
      // A fixed size may claim billions of samples in a few bytes; a size table holds each one.
      let size = fixed * perChunk;
      if (fixed === 0) for (let k = 0; k < perChunk; k += 1) size += sizeOf(sample + k);
      sample += perChunk;
      const offset = chunkOffset(chunk - 1);
      if (size > 0) ranges.push([offset, offset + size]);
    }
  }
  if (sample !== sampleCount) throw new Unverifiable();
  return ranges;
}

/** Sorted, with overlapping or touching ranges joined. */
function merge(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** True when two sorted, merged range lists share a byte. */
function overlaps(a: Range[], b: Range[]): boolean {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const [aStart, aEnd] = a[i]!;
    const [bStart, bEnd] = b[j]!;
    if (aStart < bEnd && bStart < aEnd) return true;
    if (aEnd <= bEnd) i += 1;
    else j += 1;
  }
  return false;
}

/** Renames a box in a buffer to `free` and zeroes its payload. */
function blank(bytes: Uint8Array, box: Box): void {
  bytes.set([0x66, 0x72, 0x65, 0x65], box.start + 4); // 'free'
  bytes.fill(0, box.start + box.header, box.end);
}

function inside(box: Box, outer: Box): boolean {
  return box.start >= outer.start && box.end <= outer.end;
}

/** The IDs a `tref` reference box names: a list of 32-bit track IDs. */
function referencedIds(bytes: Uint8Array, reference: Box): number[] {
  const ids: number[] = [];
  // One blanked already.
  if (reference.type === 'free') return ids;
  for (let at = reference.start + reference.header; at + 4 <= reference.end; at += 4) {
    ids.push(u32(bytes, at));
  }
  return ids;
}

function latin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return out;
}

/**
 * Reads the result again from scratch and proves it clean. `zeroed` are the dropped samples, which
 * must read back as zeros; `droppedIds` the tracks no reference may still name.
 */
async function verify(blob: Blob, zeroed: Range[], droppedIds: Set<number>): Promise<boolean> {
  let tracks = 0;
  for (const box of await topLevel(blob)) {
    if (MEDIA.has(box.type)) continue;
    if (box.end - box.start > VIDEO_MAX_BOX_READ) return false;
    const bytes = await read(blob, box.start, box.end);
    const found = analyse(bytes, box);
    if (found.locations.length > 0) return false;
    if (found.sampleEntries.some((entry) => TIMED_METADATA.has(entry))) return false;
    for (const track of found.tracks) {
      if (track.handlers.length !== 1 || !KEPT_HANDLERS.has(track.handlers[0] ?? '')) return false;
      for (const reference of track.references) {
        if (referencedIds(bytes, reference).some((id) => droppedIds.has(id))) return false;
      }
      tracks += 1;
    }
    const text = latin1(bytes);
    if (ISO6709.test(text) || XMP_PACKET.test(text)) return false;
  }
  if (tracks === 0) return false;
  for (const [start, end] of zeroed) {
    if (!(await read(blob, start, end)).every((byte) => byte === 0)) return false;
  }
  return true;
}

interface Patch {
  start: number;
  bytes: Uint8Array<ArrayBuffer>;
}

/**
 * Removes the filming location and every identifying tag from an MP4 (or QuickTime) file without
 * changing its size, drops every track that is neither video nor sound (timed metadata such as the
 * iPhone `mebx` and the GoPro `gpmd`), then verifies the result. Refuses what it cannot read
 * (`unsupported`: not a box tree, truncated), what it cannot prove clean (`cannotVerify`: sample
 * tables that do not add up, a position left anywhere outside the media data) and a non-media box or
 * dropped media too large to handle (`tooLarge`). A QuickTime file with HEVC is `serverOnly` unless
 * `options.hevc` (the server) is set.
 */
export async function scrubVideoLocation(
  file: Blob,
  options: { hevc?: boolean } = {},
): Promise<VideoScrubResult> {
  try {
    const boxes = await topLevel(file);
    if (boxes.filter((box) => box.type === 'moov').length !== 1)
      return { ok: false, reason: 'unsupported' };
    const ftyp = boxes[0];
    if (!ftyp || ftyp.end - ftyp.start > 4096) return { ok: false, reason: 'unsupported' };
    const ftypBytes = await read(file, ftyp.start, ftyp.end);
    const quickTime = fourcc(ftypBytes, ftyp.header) === 'qt  ';

    const analysed: Array<{ box: Box; bytes: Uint8Array<ArrayBuffer>; found: Findings }> = [];
    const sampleEntries: string[] = [];
    let fragmented = false;
    for (const box of boxes) {
      if (MEDIA.has(box.type)) continue;
      if (box.end - box.start > VIDEO_MAX_BOX_READ) return { ok: false, reason: 'tooLarge' };
      const bytes = box === ftyp ? ftypBytes : await read(file, box.start, box.end);
      const found = analyse(bytes, box);
      sampleEntries.push(...found.sampleEntries);
      fragmented ||= found.fragmented;
      analysed.push({ box, bytes, found });
    }

    if (!options.hevc && quickTime && sampleEntries.some((entry) => HEVC.has(entry))) {
      return { ok: false, reason: 'serverOnly' };
    }

    const mdats = boxes.filter((box) => MEDIA.has(box.type));
    const patches: Patch[] = [];
    const droppedIds = new Set<number>();
    let zeroed: Range[] = [];
    let removed = 0;
    let droppedTracks = 0;
    for (const { box, bytes, found } of analysed) {
      if (found.tracks.some((track) => track.handlers.length !== 1)) throw new Unverifiable();
      const keeps = (track: Track) => KEPT_HANDLERS.has(track.handlers[0] ?? '');
      const dropped = found.tracks.filter((track) => !keeps(track));
      const kept = found.tracks.filter(keeps);
      if (kept.some((track) => track.sampleEntries.some((entry) => TIMED_METADATA.has(entry)))) {
        throw new Unverifiable();
      }

      if (dropped.length > 0) {
        // The samples of a fragmented file are described by `trun`, outside the sample tables.
        if (fragmented || kept.length === 0) throw new Unverifiable();
        // Computed before any byte of the buffer is blanked.
        const drop = merge(dropped.flatMap((track) => sampleRanges(bytes, track)));
        const keep = merge(kept.flatMap((track) => sampleRanges(bytes, track)));
        if (overlaps(drop, keep)) throw new Unverifiable();
        for (const [start, end] of drop) {
          if (!mdats.some((mdat) => start >= mdat.start + mdat.header && end <= mdat.end)) {
            throw new Unverifiable();
          }
        }
        if (drop.reduce((sum, [start, end]) => sum + end - start, 0) > VIDEO_MAX_DROPPED_BYTES) {
          throw new TooLarge();
        }
        zeroed = zeroed.concat(drop);
        for (const track of dropped) {
          if (track.id === null) throw new Unverifiable();
          droppedIds.add(track.id);
        }
        for (const track of kept) {
          for (const reference of track.references) {
            if (referencedIds(bytes, reference).some((id) => droppedIds.has(id))) {
              blank(bytes, reference);
            }
          }
        }
      }

      const locations = found.locations.filter(
        (location) => !dropped.some((track) => inside(location, track.box)),
      );
      for (const location of locations) blank(bytes, location);
      for (const track of dropped) blank(bytes, track.box);
      removed += locations.length + dropped.length;
      droppedTracks += dropped.length;
      if (locations.length > 0 || dropped.length > 0) patches.push({ start: box.start, bytes });
    }

    zeroed = merge(zeroed);
    const longest = zeroed.reduce((most, [start, end]) => Math.max(most, end - start), 0);
    const zeros = new Uint8Array(longest);
    for (const [start, end] of zeroed) {
      patches.push({ start, bytes: zeros.subarray(0, end - start) });
    }
    patches.sort((a, b) => a.start - b.start);

    const parts: BlobPart[] = [];
    let cursor = 0;
    for (const patch of patches) {
      if (patch.start < cursor) throw new Unverifiable();
      parts.push(file.slice(cursor, patch.start), patch.bytes);
      cursor = patch.start + patch.bytes.length;
    }
    parts.push(file.slice(cursor));
    const blob = new Blob(parts, { type: file.type });

    if (blob.size !== file.size || !(await verify(blob, zeroed, droppedIds)))
      return { ok: false, reason: 'cannotVerify' };
    return { ok: true, blob, removed, droppedTracks };
  } catch (error) {
    if (error instanceof Unsupported) return { ok: false, reason: 'unsupported' };
    if (error instanceof TooLarge) return { ok: false, reason: 'tooLarge' };
    return { ok: false, reason: 'cannotVerify' };
  }
}
