/**
 * Decoding and re-encoding for `image-scrub` (M2g.7, spike S1: decode, apply the orientation, drop every
 * metadata block by writing nothing but pixels, re-encode). JPEG stays JPEG and PNG stays PNG, so the
 * object keeps its name and type; WebP stays WebP. Quality 85. The decoders are those of `avatar-resize`.
 */
import encodeJpeg, { init as initJpegEncoder } from '@jsquash/jpeg/encode.js';
import encodePng, { init as initPngEncoder } from '@jsquash/png/encode.js';
import encodeWebp, { init as initWebpEncoder } from '@jsquash/webp/encode.js';

import { jsquashCodecs } from '../avatar-resize/codecs.ts';
import type { ImageFormat, Raster } from '../avatar-resize/image.ts';

export interface ScrubCodecs {
  decode(format: ImageFormat, bytes: Uint8Array): Promise<Raster>;
  encode(format: ImageFormat, raster: Raster): Promise<Uint8Array>;
}

export const QUALITY = 85;

const compiled = new Map<string, Promise<WebAssembly.Module>>();
function wasm(specifier: string): Promise<WebAssembly.Module> {
  let module = compiled.get(specifier);
  if (!module) {
    module = Deno.readFile(new URL(specifier)).then((bytes) => WebAssembly.compile(bytes));
    compiled.set(specifier, module);
  }
  return module;
}

function simdSupported(): boolean {
  return WebAssembly.validate(
    new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253,
      15, 253, 98, 11,
    ]),
  );
}

function imageData(raster: Raster): ImageData {
  const scope = globalThis as { ImageData?: unknown };
  scope.ImageData ??= class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  };
  const data = new Uint8ClampedArray(raster.data);
  return { data, width: raster.width, height: raster.height, colorSpace: 'srgb' } as ImageData;
}

export const scrubCodecs: ScrubCodecs = {
  decode: (format, bytes) => jsquashCodecs.decode(format, bytes),

  async encode(format, raster) {
    const image = imageData(raster);
    if (format === 'jpeg') {
      await initJpegEncoder(
        await wasm(import.meta.resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm')),
      );
      return new Uint8Array(await encodeJpeg(image, { quality: QUALITY }));
    }
    if (format === 'png') {
      await initPngEncoder(
        await wasm(import.meta.resolve('@jsquash/png/codec/pkg/squoosh_png_bg.wasm')),
      );
      return new Uint8Array(await encodePng(image));
    }
    const specifier = simdSupported()
      ? import.meta.resolve('@jsquash/webp/codec/enc/webp_enc_simd.wasm')
      : import.meta.resolve('@jsquash/webp/codec/enc/webp_enc.wasm');
    await initWebpEncoder(await wasm(specifier));
    return new Uint8Array(await encodeWebp(image, { quality: QUALITY }));
  },
};
