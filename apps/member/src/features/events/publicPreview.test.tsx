import { describe, expect, it } from 'vitest';

import { fixtureChapters } from '@web/fixtures/chapters';
import { fixtureEvents } from '@web/fixtures/events';
import { EventCards } from '@web/components/data/EventCards';

import type { PublicEventRow } from '@db/contracts/publicSite';

import { OBLIGATORY_DAY_IDS, type ObligatoryDayId } from '@/domain';
import { axeViolations, renderWithProviders, screen, summarizeViolations } from '@/test';

import { PublicEventPreview } from './components/PublicEventPreview';
import { isListedOnSite, type PublicPreviewEvent } from './publicPreview';

/** The same row, as the member app's event page hands it to the preview. */
function preview(row: PublicEventRow): PublicPreviewEvent {
  const chapter = fixtureChapters.find((c) => c.id === row.chapter_id);
  return {
    title: { en: row.title_en, bg: row.title_bg },
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    datePrecision: row.date_precision,
    city: { en: row.city_en, bg: row.city_bg },
    scope: row.scope,
    chapterName: chapter ? { en: chapter.name_en, bg: chapter.name_bg } : null,
    obligatoryDay: row.obligatory_day as ObligatoryDayId | null,
    cancelled: row.cancelled,
  };
}

/** The lines of a website card that say something about the event (not its "ask" link). */
function siteLines(card: Element): string[] {
  return [...card.querySelectorAll(':scope > p, :scope > h3')]
    .filter((line) => !line.querySelector('a'))
    .map((line) => line.textContent);
}

const previewLines = (node: Element) => [...node.querySelectorAll('p')].map((p) => p.textContent);

/** Cancelled stands above the title on both; the title is the first line otherwise. */
const fixtures: PublicEventRow[] = [
  ...fixtureEvents(new Date('2027-01-10T10:00:00Z')),
  ...OBLIGATORY_DAY_IDS.map((day) => ({
    ...fixtureEvents(new Date('2027-01-10T10:00:00Z'))[0]!,
    id: `e0a00000-0000-4000-8000-0000000000${day.length}0`,
    obligatory_day: day,
  })),
];

describe('PublicEventPreview', () => {
  it.each(['bg', 'en'] as const)(
    'says in %s what the website renders for the same event',
    (lang) => {
      for (const row of fixtures) {
        const site = renderWithProviders(
          <EventCards lang={lang} events={[row]} chapters={fixtureChapters} />,
        );
        const expected = siteLines(site.container.querySelector('li')!);
        site.unmount();
        const own = renderWithProviders(<PublicEventPreview lang={lang} event={preview(row)} />);
        expect(previewLines(screen.getByTestId(`public-preview-${lang}`))).toEqual(expected);
        own.unmount();
      }
    },
  );

  it('has no accessibility violations', async () => {
    const { container } = renderWithProviders(
      <PublicEventPreview lang="bg" event={preview(fixtures[2]!)} />,
    );
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('lists an event until its day or month has passed, in Bulgaria', () => {
    const exact = { endsAt: '2027-03-10T22:30:00Z', datePrecision: 'exact' as const };
    // 22:30 UTC is already 11 March in Sofia
    expect(isListedOnSite(exact, new Date('2027-03-11T12:00:00Z'))).toBe(true);
    expect(isListedOnSite(exact, new Date('2027-03-11T22:30:00Z'))).toBe(false);
    const month = { endsAt: '2027-03-01T09:00:00Z', datePrecision: 'month' as const };
    expect(isListedOnSite(month, new Date('2027-03-31T12:00:00Z'))).toBe(true);
    expect(isListedOnSite(month, new Date('2027-04-01T12:00:00Z'))).toBe(false);
  });
});
