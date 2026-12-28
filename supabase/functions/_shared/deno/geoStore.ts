/**
 * Loads the self-hosted geo database (`geo/geo.bin`, see `core/geo.ts`) from the private Storage bucket
 * on first use and keeps it for the life of the instance. When none is stored, or it cannot be read,
 * the answer is null and the next try waits ten minutes, so a newly uploaded file is picked up without a
 * redeploy and a missing one does not cost a download per sign-in.
 */
import { decodeGeo, GEO_BUCKET, GEO_OBJECT, type GeoDatabase } from '../core/geo.ts';

type Answer<T> = PromiseLike<{ data: T | null; error: unknown }>;

export interface GeoStorage {
  storage: { from(bucket: string): { download(path: string): Answer<Blob> } };
}

const RETRY_MS = 10 * 60 * 1000;

export function geoLoader(client: () => GeoStorage, now: () => number = Date.now) {
  let loaded: Promise<GeoDatabase | null> | null = null;
  let failedAt = 0;
  const load = async (): Promise<GeoDatabase | null> => {
    const { data, error } = await client().storage.from(GEO_BUCKET).download(GEO_OBJECT);
    if (error || !data) return null;
    return decodeGeo(new Uint8Array(await data.arrayBuffer()));
  };
  return (): Promise<GeoDatabase | null> => {
    if (loaded === null && now() - failedAt >= RETRY_MS) {
      loaded = load().then(
        (database) => {
          if (database === null) {
            failedAt = now();
            loaded = null;
          }
          return database;
        },
        () => {
          failedAt = now();
          loaded = null;
          return null;
        },
      );
    }
    return loaded ?? Promise.resolve(null);
  };
}
