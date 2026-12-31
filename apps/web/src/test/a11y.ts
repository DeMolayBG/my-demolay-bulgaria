import axe, { type Result } from 'axe-core';

/**
 * Runs axe-core on a rendered tree (jsdom). Colour contrast cannot be computed there; the e2e suite
 * checks it in the browser. `expect(await axeViolations(container)).toEqual([])`
 */
export async function axeViolations(node: Element = document.body): Promise<Result[]> {
  const results = await axe.run(node, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  return results.violations;
}
