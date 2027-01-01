import { assert, assertEquals } from '@std/assert';

import { scrubBytes } from './flow.ts';
import { scrubCodecs } from './codecs.ts';
import { scrubVideoLocation } from './video.ts';

/**
 * Timed-metadata tracks (M2g Q12 follow-up): an iPhone `mebx` track and a GoPro `gpmd` track are
 * dropped, their samples zeroed in place, and the rest of the movie is left playable and upright.
 * Every file here is a synthetic box tree built at run time, with the fictional position 0.00, 0.00
 * and a fictional camera; no real video is committed.
 */

const ISO6709 = '+00.0000+000.0000/';
const enc = (text: string) => new Uint8Array([...text].map((c) => c.charCodeAt(0) & 0xff));
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const u16be = (n: number) => new Uint8Array([(n >>> 8) & 255, n & 255]);
const u32be = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const u64be = (n: number) => concat(u32be(Math.floor(n / 0x1_0000_0000)), u32be(n >>> 0));
const box = (type: string, ...payload: Uint8Array[]) => {
  const body = concat(...payload);
  return concat(u32be(8 + body.length), enc(type), body);
};
const fullBox = (type: string, ...payload: Uint8Array[]) =>
  box(type, new Uint8Array(4), ...payload);
const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** A 90° rotation (portrait iPhone video) in the 16.16 / 2.30 fixed-point display matrix of `tkhd`. */
const ROTATE_90 = concat(
  ...[0, 0x00010000, 0, 0xffff0000, 0, 0, 0, 0, 0x40000000].map((n) => u32be(n)),
);

type Kind = 'vide' | 'soun' | 'mebx' | 'gpmd' | 'text';

interface TrackPlan {
  id: number;
  kind: Kind;
  /** Sample sizes, per chunk. */
  chunks: number[][];
  /** `stsc` runs: [first chunk, samples per chunk]. */
  runs: Array<[number, number]>;
  /** The bytes of sample `i`. */
  sample: (i: number, size: number) => Uint8Array;
}

interface MovieOptions {
  brand?: 'isom' | 'qt  ';
  codec?: 'avc1' | 'hvc1';
  moovFirst?: boolean;
  co64?: boolean;
  /** Timed-metadata tracks to add (two `mebx` tracks, as recent iPhones write, is allowed). */
  timed?: Array<'mebx' | 'gpmd' | 'text'>;
  /** Put a `tref` in the video track naming the first timed track (as a chapter reference). */
  videoReference?: boolean;
  /** Add an `mvex` (a fragmented movie). */
  fragmented?: boolean;
  /** Move the first timed track's first chunk to this offset, relative to the mdat payload. */
  timedChunkAt?: number;
  /** Claim one sample more in the first timed track's `stsz` than its chunks hold. */
  badSampleCount?: boolean;
  /**
   * How sample sizes are stored: a `stsz` table (default), one fixed `stsz` size where a track's
   * samples are all alike, or a compact `stz2` table with 4, 8 or 16-bit fields.
   */
  sizes?: 'table' | 'fixed' | 4 | 8 | 16;
  /** The first timed track claims 2^32 - 1 samples of one byte each, all in its first chunk. */
  hugeSampleCount?: boolean;
  /** The first timed track has no samples and no chunks. */
  emptyTimed?: boolean;
}

const HANDLER: Record<Kind, string> = {
  vide: 'vide',
  soun: 'soun',
  mebx: 'meta',
  gpmd: 'meta',
  text: 'text',
};

/** A location sample: an iPhone `mebx` key-value sample, a GoPro `GPS5` KLV, or a text sample. */
function timedSample(kind: Kind, i: number): Uint8Array {
  if (kind === 'mebx') return concat(u32be(8 + ISO6709.length), u32be(1), enc(ISO6709));
  if (kind === 'gpmd') {
    return concat(enc('GPS5'), new Uint8Array([0x6c, 20, 0, 1]), u32be(0), u32be(0), u32be(i));
  }
  return concat(u16be(ISO6709.length), enc(ISO6709));
}

function plans(options: MovieOptions): TrackPlan[] {
  const out: TrackPlan[] = [
    {
      id: 1,
      kind: 'vide',
      // Multi-entry stsc and variable sample sizes: 2 samples in chunk 1, then 1 per chunk.
      chunks: [[10, 12], [9], [11]],
      runs: [
        [1, 2],
        [2, 1],
      ],
      sample: (i, size) => new Uint8Array(size).fill(0xa0 + i),
    },
    {
      id: 2,
      kind: 'soun',
      chunks: [[6], [6], [6]],
      runs: [[1, 1]],
      sample: (i, size) => new Uint8Array(size).fill(0xc0 + i),
    },
  ];
  (options.timed ?? []).forEach((kind, n) => {
    // A 4-bit size holds at most 15.
    const cut = options.sizes === 4 ? 15 : Infinity;
    const size = Math.min(cut, timedSample(kind, 0).length);
    const empty = n === 0 && options.emptyTimed;
    out.push({
      id: 3 + n,
      kind,
      chunks: empty ? [] : [[size], [size], [size]],
      runs: empty ? [] : [[1, 1]],
      sample: (i) => timedSample(kind, i).slice(0, cut),
    });
  });
  return out;
}

interface Movie {
  bytes: Uint8Array;
  /** Absolute ranges of each track's samples, by track ID. */
  samples: Map<number, Array<[number, number]>>;
  mdat: [number, number];
}

function movie(options: MovieOptions = {}): Movie {
  const brand = options.brand ?? 'isom';
  const tracks = plans(options);
  const ftyp = box('ftyp', enc(brand), u32be(0x200), enc(brand), enc('mp41'));

  // Interleave: chunk k of every track, in track order. Offsets relative to the mdat payload.
  const payload: Uint8Array[] = [];
  const chunkAt = new Map<number, number[]>();
  const relative = new Map<number, Array<[number, number]>>();
  let at = 0;
  for (let k = 0; k < 3; k += 1) {
    for (const track of tracks) {
      if (k >= track.chunks.length) continue;
      const sizes = track.chunks[k] ?? [];
      chunkAt.set(track.id, [...(chunkAt.get(track.id) ?? []), at]);
      const before = track.chunks.slice(0, k).flat().length;
      sizes.forEach((size, s) => {
        payload.push(track.sample(before + s, size));
        relative.set(track.id, [...(relative.get(track.id) ?? []), [at, at + size]]);
        at += size;
      });
    }
  }
  const media = concat(...payload);
  const mdat = concat(u32be(8 + media.length), enc('mdat'), media);

  const first = tracks.find((track) => track.kind !== 'vide' && track.kind !== 'soun');
  const trak = (track: TrackPlan, base: number) => {
    const sizes = track.chunks.flat();
    let offsets = (chunkAt.get(track.id) ?? []).map((offset) => base + offset);
    if (track === first && options.timedChunkAt !== undefined) {
      offsets = [base + options.timedChunkAt, ...offsets.slice(1)];
    }
    const entry =
      track.kind === 'vide'
        ? (options.codec ?? 'avc1')
        : track.kind === 'soun'
          ? 'mp4a'
          : track.kind;
    const tkhd = fullBox(
      'tkhd',
      u32be(0),
      u32be(0),
      u32be(track.id),
      // Reserved, duration, reserved, layer, alternate group, volume, reserved.
      new Uint8Array(4 + 4 + 8 + 8),
      track.kind === 'vide' ? ROTATE_90 : ROTATE_90.map(() => 0),
      u32be(track.kind === 'vide' ? 1920 << 16 : 0),
      u32be(track.kind === 'vide' ? 1080 << 16 : 0),
    );
    const references =
      track.kind === 'vide' && options.videoReference && first
        ? [box('tref', box('chap', u32be(first.id)))]
        : [];
    const huge = track === first && options.hugeSampleCount;
    const count = huge
      ? 0xffffffff
      : sizes.length + (track === first && options.badSampleCount ? 1 : 0);
    const runs: Array<[number, number]> = huge ? [[1, 0xffffffff]] : track.runs;
    const alike = sizes.every((size) => size === sizes[0]);
    let sizeTable: Uint8Array;
    if (huge) {
      sizeTable = fullBox('stsz', u32be(1), u32be(count));
    } else if (typeof options.sizes === 'number') {
      const field = options.sizes;
      const packed =
        field === 4
          ? Uint8Array.from({ length: Math.ceil(sizes.length / 2) }, (_, i) => {
              return ((sizes[2 * i] ?? 0) << 4) | (sizes[2 * i + 1] ?? 0);
            })
          : concat(...sizes.map((size) => (field === 8 ? new Uint8Array([size]) : u16be(size))));
      sizeTable = fullBox('stz2', new Uint8Array([0, 0, 0, field]), u32be(count), packed);
    } else if (options.sizes === 'fixed' && alike && sizes.length > 0) {
      sizeTable = fullBox('stsz', u32be(sizes[0]!), u32be(count));
    } else {
      sizeTable = fullBox('stsz', u32be(0), u32be(count), ...sizes.map((size) => u32be(size)));
    }
    return box(
      'trak',
      tkhd,
      ...references,
      box(
        'mdia',
        fullBox('mdhd', new Uint8Array(20)),
        fullBox('hdlr', u32be(0), enc(HANDLER[track.kind]), new Uint8Array(12), enc('\0')),
        box(
          'minf',
          // A QuickTime data handler: a second `hdlr`, which names no media type.
          fullBox('hdlr', enc('dhlr'), enc('url '), new Uint8Array(12), enc('\0')),
          box('dinf', fullBox('dref', u32be(1), fullBox('url ', new Uint8Array(0)))),
          box(
            'stbl',
            fullBox('stsd', u32be(1), box(entry, new Uint8Array(6), u16be(1), new Uint8Array(70))),
            fullBox('stts', u32be(0)),
            fullBox(
              'stsc',
              u32be(runs.length),
              ...runs.map(([chunk, per]) => concat(u32be(chunk), u32be(per), u32be(1))),
            ),
            sizeTable,
            options.co64
              ? fullBox('co64', u32be(offsets.length), ...offsets.map((o) => u64be(o)))
              : fullBox('stco', u32be(offsets.length), ...offsets.map((o) => u32be(o))),
          ),
        ),
      ),
    );
  };
  const udta = box(
    'udta',
    box('\u00a9xyz', u16be(ISO6709.length), u16be(0x15c7), enc(ISO6709)),
    box('\u00a9mak', u16be(20), u16be(0x15c7), enc('Fictional Camera Co.')),
  );
  const moovAt = (base: number) =>
    box(
      'moov',
      fullBox('mvhd', new Uint8Array(96)),
      ...tracks.map((track) => trak(track, base)),
      ...(options.fragmented ? [box('mvex', fullBox('trex', new Uint8Array(20)))] : []),
      udta,
    );

  let bytes: Uint8Array;
  let mdatStart: number;
  if (options.moovFirst) {
    // The moov size does not depend on the offsets it stores.
    mdatStart = ftyp.length + moovAt(0).length;
    bytes = concat(ftyp, moovAt(mdatStart + 8), mdat);
  } else {
    mdatStart = ftyp.length;
    bytes = concat(ftyp, mdat, moovAt(mdatStart + 8));
  }
  const samples = new Map<number, Array<[number, number]>>();
  for (const [id, ranges] of relative) {
    samples.set(
      id,
      ranges.map(([s, e]) => [mdatStart + 8 + s, mdatStart + 8 + e]),
    );
  }
  return { bytes, samples, mdat: [mdatStart, mdatStart + mdat.length] };
}

// ---- a small reader of the result, independent of the scrubber -----------------------------------

interface ReadBox {
  type: string;
  start: number;
  end: number;
}

function boxesIn(bytes: Uint8Array, start: number, end: number): ReadBox[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: ReadBox[] = [];
  for (let at = start; at + 8 <= end;) {
    const size = view.getUint32(at);
    assert(size >= 8 && at + size <= end, `box at ${at} fits`);
    out.push({ type: latin1(bytes.subarray(at + 4, at + 8)), start: at, end: at + size });
    at += size;
  }
  return out;
}

const child = (bytes: Uint8Array, parent: ReadBox, type: string, skip = 8) =>
  boxesIn(bytes, parent.start + skip, parent.end).find((b) => b.type === type);

interface ReadTrack {
  handler: string;
  tkhd: Uint8Array;
  offsets: number[];
  children: string[];
}

function readTracks(bytes: Uint8Array): ReadTrack[] {
  const moov = boxesIn(bytes, 0, bytes.length).find((b) => b.type === 'moov')!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return boxesIn(bytes, moov.start + 8, moov.end)
    .filter((b) => b.type === 'trak')
    .map((trak) => {
      const mdia = child(bytes, trak, 'mdia')!;
      const hdlr = child(bytes, mdia, 'hdlr')!;
      const stbl = child(bytes, child(bytes, mdia, 'minf')!, 'stbl')!;
      const stco = child(bytes, stbl, 'stco');
      const co64 = child(bytes, stbl, 'co64');
      const table = (stco ?? co64)!;
      const count = view.getUint32(table.start + 12);
      const offsets = Array.from({ length: count }, (_, i) =>
        stco
          ? view.getUint32(table.start + 16 + i * 4)
          : Number(view.getBigUint64(table.start + 16 + i * 8)),
      );
      const tkhd = child(bytes, trak, 'tkhd')!;
      return {
        handler: latin1(bytes.subarray(hdlr.start + 16, hdlr.start + 20)),
        tkhd: bytes.slice(tkhd.start, tkhd.end),
        offsets,
        children: boxesIn(bytes, trak.start + 8, trak.end).map((b) => b.type),
      };
    });
}

async function scrubbed(file: Uint8Array, hevc = false) {
  const result = await scrubVideoLocation(new Blob([file.slice()]), { hevc });
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return { ...result, bytes: new Uint8Array(await result.blob.arrayBuffer()) };
}

function assertDropped(fixture: Movie, after: Uint8Array, droppedIds: number[]) {
  const before = fixture.bytes;
  assertEquals(after.length, before.length);
  // The top-level layout is unchanged: same boxes, same offsets.
  assertEquals(
    boxesIn(after, 0, after.length).map((b) => [b.type, b.start, b.end]),
    boxesIn(before, 0, before.length).map((b) => [b.type, b.start, b.end]),
  );
  const text = latin1(after);
  for (const gone of [ISO6709, 'mebx', 'gpmd', 'GPS5', '\u00a9xyz', 'Fictional Camera', 'udta']) {
    assert(!text.includes(gone), `${gone} is gone`);
  }
  // The dropped samples are zeros; the kept ones are byte for byte the same.
  for (const [id, ranges] of fixture.samples) {
    for (const [start, end] of ranges) {
      if (droppedIds.includes(id)) {
        assert(
          after.subarray(start, end).every((byte) => byte === 0),
          `track ${id} zeroed`,
        );
      } else {
        assertEquals(after.subarray(start, end), before.subarray(start, end));
      }
    }
  }
  // Only video and sound are left, with their chunk offsets and their display matrix unchanged.
  const kept = readTracks(before).filter((t) => t.handler === 'vide' || t.handler === 'soun');
  const left = readTracks(after);
  assertEquals(
    left.map((t) => t.handler),
    ['vide', 'soun'],
  );
  assertEquals(
    left.map((t) => t.offsets),
    kept.map((t) => t.offsets),
  );
  assertEquals(left[0]!.tkhd, kept[0]!.tkhd);
  assertEquals(left[0]!.tkhd.subarray(8 + 4 + 36, 8 + 4 + 36 + 36), ROTATE_90);
}

// ---- drops ---------------------------------------------------------------------------------------

for (const moovFirst of [false, true]) {
  for (const co64 of [false, true]) {
    Deno.test(
      `an iPhone mebx track is dropped and zeroed (moov ${moovFirst ? 'first' : 'last'}, ${co64 ? 'co64' : 'stco'})`,
      async () => {
        const fixture = movie({ timed: ['mebx'], moovFirst, co64 });
        assert(latin1(fixture.bytes).includes(ISO6709));
        const result = await scrubbed(fixture.bytes);
        assertEquals([result.droppedTracks, result.removed], [1, 2]);
        assertDropped(fixture, result.bytes, [3]);
      },
    );
  }
}

Deno.test('two mebx tracks and a GoPro gpmd track are all dropped', async () => {
  const fixture = movie({ timed: ['mebx', 'mebx', 'gpmd'] });
  const result = await scrubbed(fixture.bytes);
  assertEquals(result.droppedTracks, 3);
  assertDropped(fixture, result.bytes, [3, 4, 5]);
});

Deno.test(
  'a text (chapter) track is dropped with the reference the video track had to it',
  async () => {
    const fixture = movie({ timed: ['text'], videoReference: true });
    assert(readTracks(fixture.bytes)[0]!.children.includes('tref'));
    const result = await scrubbed(fixture.bytes);
    assertDropped(fixture, result.bytes, [3]);
    // The `tref` box stays, with its `chap` reference blanked to `free`.
    const video = readTracks(result.bytes)[0]!;
    assert(!latin1(result.bytes).includes('chap'));
    assertEquals(video.children, ['tkhd', 'tref', 'mdia']);
  },
);

Deno.test(
  'an iPhone .mov with HEVC and a mebx track is cleaned and marked by the server',
  async () => {
    const fixture = movie({ brand: 'qt  ', codec: 'hvc1', timed: ['mebx'] });
    // The phone leaves it to the server.
    const phone = await scrubVideoLocation(new Blob([fixture.bytes.slice()]));
    assertEquals(phone, { ok: false, reason: 'serverOnly' });
    const clean = await scrubBytes('resources', 'p/clip.mov', fixture.bytes, scrubCodecs);
    assert(clean);
    assertEquals(clean.contentType, 'video/quicktime');
    assertDropped(fixture, clean.bytes, [3]);
  },
);

for (const sizes of ['fixed', 4, 8, 16] as const) {
  Deno.test(
    `samples sized by ${sizes === 'fixed' ? 'a fixed stsz size' : `a ${sizes}-bit stz2 table`} are found and zeroed`,
    async () => {
      const fixture = movie({ timed: ['mebx', 'gpmd'], sizes });
      const result = await scrubbed(fixture.bytes);
      assertEquals(result.droppedTracks, 2);
      assertDropped(fixture, result.bytes, [3, 4]);
    },
  );
}

Deno.test('an empty timed track (no samples, no chunks) is dropped, not refused', async () => {
  const fixture = movie({ timed: ['mebx'], emptyTimed: true });
  const result = await scrubbed(fixture.bytes);
  assertEquals(result.droppedTracks, 1);
  assertDropped(fixture, result.bytes, [3]);
});

Deno.test('a movie with no timed metadata is only stripped of its tags', async () => {
  const fixture = movie();
  const result = await scrubbed(fixture.bytes);
  assertEquals([result.droppedTracks, result.removed], [0, 1]);
  assertDropped(fixture, result.bytes, []);
});

// ---- refusals -------------------------------------------------------------------------------------

const refused = async (options: MovieOptions) =>
  await scrubVideoLocation(new Blob([movie(options).bytes.slice()]));

Deno.test('a fragmented movie with a track to drop is refused', async () => {
  assertEquals(await refused({ timed: ['mebx'], fragmented: true }), {
    ok: false,
    reason: 'cannotVerify',
  });
  // Without a track to drop it is cleaned as before.
  assert((await refused({ fragmented: true })).ok);
});

Deno.test('dropped samples that overlap a video sample are refused', async () => {
  // The first video sample starts at payload offset 0.
  assertEquals(await refused({ timed: ['mebx'], timedChunkAt: 4 }), {
    ok: false,
    reason: 'cannotVerify',
  });
});

Deno.test('dropped samples outside mdat are refused', async () => {
  assertEquals(await refused({ timed: ['gpmd'], timedChunkAt: 1_000_000 }), {
    ok: false,
    reason: 'cannotVerify',
  });
  // Before mdat: inside ftyp.
  assertEquals(await refused({ timed: ['gpmd'], timedChunkAt: -16 }), {
    ok: false,
    reason: 'cannotVerify',
  });
});

Deno.test('sample tables that do not add up are refused', async () => {
  assertEquals(await refused({ timed: ['mebx'], badSampleCount: true }), {
    ok: false,
    reason: 'cannotVerify',
  });
});

Deno.test('a fixed sample size claiming 2^32 - 1 samples is refused at once', async () => {
  const started = performance.now();
  assertEquals(await refused({ timed: ['mebx'], hugeSampleCount: true }), {
    ok: false,
    reason: 'cannotVerify',
  });
  assert(performance.now() - started < 1000, 'no loop over the claimed samples');
});

Deno.test('the server answers videoUnverifiable for a movie it cannot prove clean', async () => {
  const bytes = movie({ timed: ['mebx'], fragmented: true }).bytes;
  try {
    await scrubBytes('resources', 'p/clip.mp4', bytes, scrubCodecs);
    throw new Error('not refused');
  } catch (error) {
    assertEquals((error as { key?: string }).key, 'edgeErrors.errors.videoUnverifiable');
  }
});
