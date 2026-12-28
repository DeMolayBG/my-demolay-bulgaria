/**
 * M2g.7 on a running full stack: `usage-session` stores a sign-in the dashboards read, and `image-scrub`
 * cleans a library picture in place, after which the Chairman can approve it; an unscrubbed picture is still
 * refused at approval.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import {
  fn,
  query,
  resetLimits,
  root,
  rpc,
  running,
  serviceKey,
  tokenOf,
  url,
} from '../../tools/functions-stack';

const photo = readFileSync(
  path.join(root, 'supabase/functions/avatar-resize/fixtures/photo-gps.jpg'),
);
const picture = readFileSync(
  path.join(root, 'supabase/functions/avatar-resize/fixtures/picture.png'),
);

async function storage(
  method: string,
  object: string,
  token: string,
  body?: Buffer,
  type?: string,
) {
  return fetch(`${url}/storage/v1/object/${object}`, {
    method,
    headers: {
      apikey: token === serviceKey ? serviceKey : token,
      authorization: `Bearer ${token}`,
      ...(type && { 'content-type': type }),
    },
    ...(body && { body: new Uint8Array(body) }),
  });
}

const INPUT = (title: string) => ({
  translations: {
    en: { title, description: 'Fictional integration submission.' },
    bg: { title: `Тест ${title}`, description: 'Измислено описание.' },
  },
  category: 'forms',
  language: 'both',
  version: '1.0',
  visibility: 'all_members',
});

describe.skipIf(!running)('M2g.7 functions on a full stack', () => {
  let member: string;
  let advisor: string;
  let admin: string;

  beforeAll(async () => {
    await resetLimits();
    member = await tokenOf('u-member');
    advisor = await tokenOf('u-advisor');
    admin = await tokenOf('u-admin');
  });

  /** Reserves, uploads, optionally scrubs, then submits; returns the item id and its object path. */
  async function submit(bytes: Buffer, fileType: 'jpg' | 'png', scrub: boolean) {
    const reservation = await rpc<{ uploadId: string; path: string }>(
      'begin_resource_submission',
      { p_file_name: `fixture.${fileType}`, p_file_type: fileType, p_file_size: bytes.length },
      member,
    );
    const type = fileType === 'jpg' ? 'image/jpeg' : 'image/png';
    expect(
      (await storage('POST', `resources/${reservation.path}`, member, bytes, type)).status,
    ).toBe(200);
    if (scrub) {
      const answer = await fn<{ scrubbed?: boolean }>('image-scrub', {
        token: member,
        body: { bucket: 'resources', path: reservation.path },
      });
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      expect(answer.body.scrubbed).toBe(true);
    }
    const created = await rpc<{ id: string; status: string }>(
      'submit_resource',
      {
        p_upload_id: reservation.uploadId,
        p_input: INPUT(`Scrub ${Date.now()}`),
        p_consent: true,
        p_request_id: randomUUID(),
      },
      member,
    );
    expect(created.status).toBe('pending');
    return { id: created.id, path: reservation.path };
  }

  it('records a sign-in session the administrator sees among the recent ones', async () => {
    const answer = await fn<{ sessionId: string }>('usage-session', { token: member, body: {} });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    // Stored for the verified user; the user agent only as a short family, never the raw string.
    const rows = await query<{ user_id: string; ua_family: string | null }>(
      'select user_id, ua_family from public.usage_sessions where id = $1',
      [answer.body.sessionId],
    );
    expect(rows).toHaveLength(1);
    expect((rows[0]?.ua_family ?? '').length).toBeLessThanOrEqual(40);
    const recent = await rpc<{ items: Array<{ sessionId?: string; id?: string }> }>(
      'usage_recent_sessions',
      { p_limit: 20 },
      admin,
    );
    expect(recent.items.length).toBeGreaterThan(0);
    // The anonymous key is not a person.
    expect((await fn('usage-session', { body: {} })).status).toBe(401);
  });

  it('cleans a library picture in place; then the Chairman approves it', async () => {
    expect(photo.includes(Buffer.from('Exif'))).toBe(true);
    const item = await submit(photo, 'jpg', true);
    const stored = Buffer.from(
      await (await storage('GET', `resources/${item.path}`, serviceKey)).arrayBuffer(),
    );
    expect(stored.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(stored.includes(Buffer.from('Exif'))).toBe(false);
    const approved = await rpc<{ status: string }>(
      'approve_resource',
      { p_id: item.id, p_request_id: randomUUID() },
      advisor,
    );
    expect(approved.status).toBe('active');
  });

  it("refuses another member's object and leaves an unscrubbed picture unapprovable", async () => {
    const item = await submit(picture, 'png', false);
    const foreign = await fn('image-scrub', {
      token: advisor,
      body: { bucket: 'resources', path: item.path },
    });
    expect(foreign.status).toBe(403);
    await expect(
      rpc('approve_resource', { p_id: item.id, p_request_id: randomUUID() }, advisor),
    ).rejects.toThrow(/notScrubbed/);
  });
});
