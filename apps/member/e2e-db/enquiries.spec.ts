import { expect, test } from '@playwright/test';

import { adminClient } from '../src/test/stack/client';
import { collectConsoleProblems } from './support/console';
import { uniqueName } from './support/data';
import { apiAs, signInAs } from './support/session';

/**
 * M5.7 enquiries against the local stack: an enquiry arrives the way the public form's edge function
 * saves it (the service-only `service_enquiry_submit`; the function itself has its own tests), the
 * Chapter Chairman finds it in the inbox and marks it answered.
 */

const CHAPTER_1 = 'c0a00000-0000-4000-8000-000000000001';

test('from the public form to answered @mobile', async ({ page }) => {
  const problems = collectConsoleProblems(page);
  const name = uniqueName('Enquirer');
  const tag = crypto.randomUUID().replaceAll('-', '');
  const sent = await adminClient().rpc('service_enquiry_submit', {
    p_input: {
      enquirer: 'parent',
      chapterId: CHAPTER_1,
      firstName: name,
      email: `${tag}@example.org`,
      message: 'When do you meet?',
      locale: 'en',
      privacyAccepted: true,
    },
    p_client_hash: `${tag}${tag}`,
  });
  expect(sent.error).toBeNull();

  const api = await apiAs('u-advisor');
  expect((await api.rpc('onboarding_skip')).error).toBeNull();
  await signInAs(page, 'u-advisor');
  await page.goto('/enquiries');
  await page.getByRole('table', { name: 'Enquiries from the website' }).getByText(name).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  const id = new URL(page.url()).pathname.split('/').at(-1);
  await page.getByRole('button', { name: 'Mark as answered' }).click();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();

  const stored = await api.rpc('enquiry_get', { p_id: id });
  expect(stored.data).toMatchObject({ status: 'answered', firstName: name });
  expect((await api.rpc('enquiry_delete', { p_id: id })).error).toBeNull();
  expect(problems).toEqual([]);
});
