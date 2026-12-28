import { describe, expect, it } from 'vitest';

import { db } from '@/data/store';
import { axeViolations, renderWithProviders, screen, summarizeViolations } from '@/test';

import { setPointsEnabled } from '../lib/pointsTesting';
import { EventPointsActivityField } from './EventPointsActivityField';

/** A published social event of ch-1 with an empty attendance sheet. */
function socialEvent(): string {
  const e = db.find(
    'events',
    (x) =>
      x.chapterId === 'ch-1' &&
      x.status === 'published' &&
      x.category === 'social' &&
      !db.find('attendance', (a) => a.eventId === x.id).length,
  )[0];
  if (!e) throw new Error('no social event of ch-1 without a sheet');
  return e.id;
}

describe('EventPointsActivityField', () => {
  it('is not shown while the points are off', async () => {
    renderWithProviders(<EventPointsActivityField eventId={socialEvent()} />, {
      persona: 'chapter_secretary',
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByLabelText('Points for attendance')).not.toBeInTheDocument();
  });

  it('shows the default from the category and saves a rehearsal', async () => {
    setPointsEnabled(true);
    const { user, container } = renderWithProviders(
      <EventPointsActivityField eventId={socialEvent()} />,
      { persona: 'chapter_secretary' },
    );
    const select = await screen.findByLabelText('Points for attendance');
    expect(select).toHaveDisplayValue(/^From the category: /);
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
    await user.selectOptions(select, 'rehearsal');
    expect(await screen.findByText('Points for attendance saved.')).toBeInTheDocument();
    expect(await screen.findByText(/30 points for each brother present/)).toBeInTheDocument();
  });
});
