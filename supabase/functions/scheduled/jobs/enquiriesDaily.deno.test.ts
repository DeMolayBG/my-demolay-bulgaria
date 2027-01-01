import { assert, assertEquals } from '@std/assert';

import { enquiriesDaily } from './enquiriesDaily.ts';
import { fakes, hasNoPersonalData } from './testFakes.ts';

Deno.test('calls the SQL once, with no argument, and answers its counts', async () => {
  const fake = fakes({ rpc: { service_enquiries_daily: () => ({ purged: 2, reminded: 1 }) } });
  const result = await enquiriesDaily(fake.context);
  assertEquals(result, { ok: true, summary: { purged: 2, reminded: 1 } });
  assertEquals(
    fake.calls.map((call) => [call.name, call.args]),
    [['service_enquiries_daily', {}]],
  );
  assert(hasNoPersonalData(result.summary));
});

Deno.test('counts only: an unexpected key in the answer fails the job', async () => {
  const fake = fakes({
    rpc: {
      service_enquiries_daily: () => ({
        purged: 0,
        reminded: 0,
        emails: ['someone@example.org'],
      }),
    },
  });
  assertEquals(await enquiriesDaily(fake.context), { ok: false, summary: { failed: 1 } });
  assert(!fake.lines.join('\n').includes('example.org'));
});

Deno.test('a database failure is a failed run with no detail', async () => {
  const fake = fakes({
    rpc: {
      service_enquiries_daily: () => {
        throw new Error('boom');
      },
    },
  });
  assertEquals(await enquiriesDaily(fake.context), { ok: false, summary: { failed: 1 } });
  assertEquals(fake.lines.length, 1);
  assert(fake.lines[0]!.includes('enquiries_daily_failed'));
});
