import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen } from '@/test';

import { setPointsEnabled } from '../lib/pointsTesting';
import { ChildPointsLink } from './ChildPointsLink';

describe('ChildPointsLink', () => {
  it("links a parent to the child's points while they are on", async () => {
    setPointsEnabled(true);
    renderWithProviders(<ChildPointsLink childId="u-member" name="Martin Georgiev" />, {
      persona: 'parent',
    });
    expect(await screen.findByRole('link', { name: 'Points of Martin Georgiev' })).toHaveAttribute(
      'href',
      '/points/u-member',
    );
  });
});
