import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { publicData } from '@web/lib/publicData';
import { href, type Lang } from '@web/lib/routes';

import { EventCards } from './EventCards';
import { SectionLink } from './SectionLink';
import { Unavailable } from './Unavailable';

/** The next three events on the home page. Renders nothing when there is nothing to show. */
export async function NextEvents({ lang }: { lang: Lang }) {
  const data = publicData();
  const [events, chapters] = await Promise.all([data.events({ limit: 3 }), data.chapters()]);
  if (events.ok && events.data.length === 0) return null;
  const t = dictionary(lang).events;
  return (
    <Section title={t.homeTitle}>
      {events.ok ? (
        <>
          <EventCards
            lang={lang}
            events={events.data}
            chapters={chapters.ok ? chapters.data : []}
          />
          <SectionLink href={href(lang, '/events')}>{t.all}</SectionLink>
        </>
      ) : (
        <Unavailable lang={lang} />
      )}
    </Section>
  );
}
