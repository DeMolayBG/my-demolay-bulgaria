import {
  FICTIONAL_CAMERA_MAKE,
  FICTIONAL_CAMERA_MODEL,
  FICTIONAL_ISO6709,
  ascii,
  concat,
  u16be,
  u32be,
  type Bytes,
} from './binary';

/**
 * A synthetic MP4 (or QuickTime) box tree built at run time, with a fictional filming place
 * (0.00, 0.00): a `©xyz` and a `loci` box under `moov/udta` (next to `©mak`, `©mod` and `©swr` naming
 * the fictional camera), and an Apple `moov/meta` with `com.apple.quicktime.location.ISO6709` and
 * `.location.accuracy.horizontal` items (and `com.apple.quicktime.make` and `.model` items).
 * No real video is committed. The sample tables point into `mdat`, whose bytes are a counting
 * pattern so a test can prove they are untouched.
 */
export interface Mp4FixtureOptions {
  /** Major brand: 'isom' (MP4, default) or 'qt  ' (QuickTime .mov). */
  brand?: 'isom' | 'qt  ';
  /** Video sample entry (default 'avc1', H.264). */
  codec?: 'avc1' | 'hvc1';
  /** Add the location boxes and items (default true). */
  location?: boolean;
  /** Add the `udta` and `meta` boxes at all (default true). */
  metadata?: boolean;
  /**
   * Add a second track whose one sample, after the media pattern in `mdat`, is timed metadata of
   * this kind carrying the fictional position.
   */
  timedMetadata?: 'gpmd' | 'mebx' | 'text';
  /** Payload size of `mdat` (default 64 bytes). */
  mdatSize?: number;
  /** Put `moov` before `mdat` (default false: phones write `mdat` first). */
  moovFirst?: boolean;
}

export interface Mp4Fixture {
  blob: Blob;
  /** Offsets of the boxes, including their headers. */
  moov: { start: number; size: number };
  mdat: { start: number; size: number };
  /** How many metadata boxes (`udta`, `meta`) the fixture carries. */
  locations: number;
  /** The timed-metadata sample in `mdat`, when there is one. */
  timedSample?: { start: number; size: number };
}

function box(type: string, ...payload: Uint8Array[]): Bytes {
  const body = concat(...payload);
  return concat(u32be(8 + body.length), ascii(type), body);
}

/** `©xyz` begins with the byte 0xA9, which is not ASCII. */
function boxRaw(type: Uint8Array, ...payload: Uint8Array[]): Bytes {
  const body = concat(...payload);
  return concat(u32be(8 + body.length), type, body);
}

function fullBox(type: string, ...payload: Uint8Array[]): Bytes {
  return box(type, new Uint8Array(4), ...payload);
}

function hdlr(handler: string): Bytes {
  return fullBox('hdlr', u32be(0), ascii(handler), new Uint8Array(12), ascii('\0'));
}

function sampleEntry(type: string): Bytes {
  // Six reserved bytes, the data reference index, then the codec-specific fields (zeros here).
  return box(type, new Uint8Array(6), u16be(1), new Uint8Array(70));
}

/** `samples`: one chunk at `mdatOffset` holding that many bytes in one sample (0: none). */
function track(id: number, handler: string, entry: string, mdatOffset: number, samples = 0): Bytes {
  // Creation and modification times, then the track ID; the rest (and the matrix) zeros here.
  const tkhd = new Uint8Array(80);
  tkhd.set(u32be(id), 8);
  return box(
    'trak',
    fullBox('tkhd', tkhd),
    box(
      'mdia',
      fullBox('mdhd', new Uint8Array(20)),
      hdlr(handler),
      box(
        'minf',
        box('dinf', fullBox('dref', u32be(1), fullBox('url ', new Uint8Array(0)))),
        box(
          'stbl',
          fullBox('stsd', u32be(1), sampleEntry(entry)),
          fullBox('stts', u32be(0)),
          samples > 0
            ? fullBox('stsc', u32be(1), u32be(1), u32be(1), u32be(1))
            : fullBox('stsc', u32be(0)),
          samples > 0
            ? fullBox('stsz', u32be(samples), u32be(1))
            : fullBox('stsz', u32be(0), u32be(0)),
          fullBox('stco', u32be(1), u32be(mdatOffset)),
        ),
      ),
    ),
  );
}

/** An `ilst` item: its type is the 1-based index of its key in `keys`, not a four-character code. */
function dataItem(index: number, value: string): Bytes {
  const data = box('data', u32be(1), u32be(0), ascii(value));
  return concat(u32be(8 + data.length), u32be(index), data);
}

function appleMeta(location: boolean): Bytes {
  const keys = [
    ...(location
      ? ['com.apple.quicktime.location.ISO6709', 'com.apple.quicktime.location.accuracy.horizontal']
      : []),
    'com.apple.quicktime.make',
    'com.apple.quicktime.model',
  ];
  const values = [
    ...(location ? [FICTIONAL_ISO6709, '5.000000'] : []),
    FICTIONAL_CAMERA_MAKE,
    FICTIONAL_CAMERA_MODEL,
  ];
  const keyEntries = keys.map((key) => concat(u32be(8 + key.length), ascii('mdta'), ascii(key)));
  // QuickTime `meta` is a plain container (no version and flags), unlike the ISO one.
  return box(
    'meta',
    hdlr('mdta'),
    fullBox('keys', u32be(keys.length), ...keyEntries),
    box('ilst', ...values.map((value, i) => dataItem(i + 1, value))),
  );
}

/** A QuickTime text item (`©mak`, `©mod`...): its type begins with the byte 0xA9. */
function textItem(code: string, value: string): Bytes {
  return boxRaw(
    concat(new Uint8Array([0xa9]), ascii(code)),
    u16be(value.length),
    u16be(0x15c7),
    ascii(value),
  );
}

function udta(location: boolean): Bytes {
  const camera = [
    textItem('mak', FICTIONAL_CAMERA_MAKE),
    textItem('mod', FICTIONAL_CAMERA_MODEL),
    textItem('swr', 'Fictional OS 1.0'),
  ];
  if (!location) return box('udta', box('name', ascii('clip')), ...camera);
  const xyz = boxRaw(
    new Uint8Array([0xa9, 0x78, 0x79, 0x7a]),
    u16be(FICTIONAL_ISO6709.length),
    u16be(0x15c7),
    ascii(FICTIONAL_ISO6709),
  );
  const loci = fullBox(
    'loci',
    u16be(0x15c7),
    ascii('Null Island\0'),
    new Uint8Array([0]),
    u32be(0),
    u32be(0),
    u32be(0),
    ascii('earth\0'),
    ascii('\0'),
  );
  return box('udta', xyz, loci, ...camera);
}

export function mp4WithLocation({
  brand = 'isom',
  codec = 'avc1',
  location = true,
  metadata = true,
  timedMetadata,
  mdatSize = 64,
  moovFirst = false,
}: Mp4FixtureOptions = {}): Mp4Fixture {
  const ftyp = box('ftyp', ascii(brand), u32be(0x200), ascii(brand), ascii('mp41'));
  const pattern = new Uint8Array(mdatSize);
  for (let i = 0; i < mdatSize; i += 1) pattern[i] = (i * 7 + 3) & 0xff;
  const timed = timedMetadata ? ascii(`${timedMetadata}:${FICTIONAL_ISO6709}`) : new Uint8Array(0);
  const mdatHeader = concat(u32be(8 + mdatSize + timed.length), ascii('mdat'));

  const build = (mdatStart: number) =>
    box(
      'moov',
      fullBox('mvhd', new Uint8Array(96)),
      track(1, 'vide', codec, mdatStart + 8),
      ...(timedMetadata
        ? [
            track(
              2,
              timedMetadata === 'text' ? 'text' : 'meta',
              timedMetadata,
              mdatStart + 8 + mdatSize,
              timed.length,
            ),
          ]
        : []),
      ...(metadata ? [udta(location), appleMeta(location)] : []),
    );

  let moov: Bytes;
  let parts: BlobPart[];
  let moovStart: number;
  let mdatStart: number;
  if (moovFirst) {
    moovStart = ftyp.length;
    // The moov size does not depend on the offset it stores.
    mdatStart = moovStart + build(0).length;
    moov = build(mdatStart);
    parts = [ftyp, moov, mdatHeader, pattern, timed];
  } else {
    mdatStart = ftyp.length;
    moov = build(mdatStart);
    moovStart = mdatStart + mdatHeader.length + mdatSize + timed.length;
    parts = [ftyp, mdatHeader, pattern, timed, moov];
  }
  return {
    blob: new Blob(parts, { type: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4' }),
    moov: { start: moovStart, size: moov.length },
    mdat: { start: mdatStart, size: 8 + mdatSize + timed.length },
    locations: metadata ? 2 : 0,
    ...(timedMetadata && { timedSample: { start: mdatStart + 8 + mdatSize, size: timed.length } }),
  };
}
