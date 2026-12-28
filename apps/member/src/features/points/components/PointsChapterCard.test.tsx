import { describe, expect, it } from 'vitest';

import { renderWithProviders, screen } from '@/test';

import { recordLogistics } from '../lib/pointsTesting';
import { PointsChapterCard } from './PointsChapterCard';

describe('PointsChapterCard', () => {
  it('stays hidden while the points are off', async () => {
    renderWithProviders(<PointsChapterCard chapterId="ch-1" />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("Brothers' points")).not.toBeInTheDocument();
  });

  it('shows a brother his total and the way to the table', async () => {
    await recordLogistics('u-member');
    renderWithProviders(<PointsChapterCard chapterId="ch-1" />);
    expect(await screen.findByText('My points this term: 10')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the table' })).toHaveAttribute(
      'href',
      '/chapter/points',
    );
  });

  it('is not shown for another chapter', async () => {
    await recordLogistics('u-member');
    renderWithProviders(<PointsChapterCard chapterId="ch-2" />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText('See the table')).not.toBeInTheDocument();
  });
});
