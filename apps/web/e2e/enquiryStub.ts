import type { Page } from '@playwright/test';

import { enquirySubmitRequestSchema } from '../../../supabase/contracts/functions';

/*
 * The enquiry function and Cloudflare's script, stubbed for the pages of `/join`: nothing leaves the
 * machine. playwright.config.ts gives the build this address and a test site key.
 */
export const FUNCTION = 'http://localhost:54399/functions/v1/enquiry-submit';
/** The one request to another host that is allowed, and here answered by the stub. */
export const TURNSTILE_REQUEST = 'request to challenges.cloudflare.com';
const TURNSTILE =
  "window.turnstile = { render: (el, o) => { el.textContent = 'turnstile stub'; o.callback('human'); return 'w'; }, remove: () => {} };";

/** Returns what was submitted. */
export async function stubEnquiry(page: Page, { under14 = true } = {}) {
  const sent: unknown[] = [];
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: TURNSTILE }),
  );
  await page.route(FUNCTION, async (route) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin };
    const body = enquirySubmitRequestSchema.parse(route.request().postDataJSON());
    if (body.action === 'submit') sent.push(body);
    await route.fulfill({
      headers,
      json: body.action === 'token' ? { token: 'stub', under14 } : { received: true },
    });
  });
  return sent;
}
