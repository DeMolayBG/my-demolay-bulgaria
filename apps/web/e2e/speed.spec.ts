import { devices, expect, test, type Page } from '@playwright/test';

import { href, type WebRoute } from '../src/lib/routes';

/*
 * Speed on a simulated mid-range phone (M5.8): the largest content within 2.5 seconds and at most
 * 170 KB of compressed JavaScript on a content page. The phone and its line are Lighthouse's mobile
 * profile: a four times slower processor, 1.6 Mbit/s down and 150 ms of delay. The median of three
 * cold loads is judged, so that one busy moment of the machine does not fail the run.
 */
const LCP_LIMIT_MS = 2_500;
const JS_LIMIT_BYTES = 170 * 1024;
// A real phone's profile, screen included: with the desktop screen of the two projects Chromium's
// preload scanner asks for the widest picture as well as the right one.
test.use({ ...devices['Pixel 7'] });

const CONTENT_PAGES: WebRoute[] = ['/', '/about', '/programmes', '/parents', '/news'];

async function load(page: Page, address: string) {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.clearBrowserCache');
  await session.send('Network.setCacheDisabled', { cacheDisabled: true });
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(address, { waitUntil: 'networkidle' });
  const measured = await page.evaluate(
    () =>
      new Promise<{ lcp: number; js: number }>((resolve) => {
        new PerformanceObserver((list) => {
          const scripts = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
            .filter((entry) => new URL(entry.name).pathname.endsWith('.js'))
            // The compressed size of the body, as it came over the line.
            .reduce((sum, entry) => sum + entry.encodedBodySize, 0);
          resolve({ lcp: list.getEntries().at(-1)!.startTime, js: scripts });
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      }),
  );
  await session.detach();
  return measured;
}

for (const route of CONTENT_PAGES) {
  test(`${route} is fast enough on a mid-range phone`, async ({ page }, testInfo) => {
    // Once: the profile above replaces the screen of both projects.
    test.skip(testInfo.project.name !== 'mobile', 'measured in one project only');
    test.setTimeout(90_000);
    const address = href('bg', route);
    const runs = [];
    for (let run = 0; run < 3; run += 1) runs.push(await load(page, address));
    const lcp = runs.map((run) => run.lcp).sort((a, b) => a - b)[1]!;
    const js = runs[0]!.js;
    test.info().annotations.push({
      type: 'speed',
      description: `${address}: LCP ${Math.round(lcp)} ms, JavaScript ${Math.round(js / 1024)} KB`,
    });
    expect(js, 'JavaScript was measured').toBeGreaterThan(0);
    expect(js).toBeLessThanOrEqual(JS_LIMIT_BYTES);
    expect(lcp).toBeLessThanOrEqual(LCP_LIMIT_MS);
  });
}
