import { Hero } from '@web/components/blocks/Hero';
import { Section } from '@web/components/blocks/Section';
import { EventCards } from '@web/components/data/EventCards';
import { Unavailable } from '@web/components/data/Unavailable';
import { dictionary } from '@web/i18n';
import { pageLang } from '@web/lib/pageLang';
import { publicData } from '@web/lib/publicData';
import { byMonth } from '@web/lib/publicFormat';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/events'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang).events;
  return pageMetadata(lang, '/events', { title: t.title, description: t.lead });
}

export default async function Page({ params }: PageProps<'/[lang]/events'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang).events;
  const data = publicData();
  const [events, chapters] = await Promise.all([data.events(), data.chapters()]);
  const months = events.ok ? byMonth(lang, events.data) : [];
  return (
    <>
      <Hero title={t.title} lead={t.lead} />
      {months.length === 0 ? (
        <Section tone="paper">{events.ok ? <p>{t.none}</p> : <Unavailable lang={lang} />}</Section>
      ) : (
        months.map(({ month, events: inMonth }, index) => (
          <Section key={month} title={month} tone={index % 2 === 0 ? 'paper' : 'white'}>
            <EventCards lang={lang} events={inMonth} chapters={chapters.ok ? chapters.data : []} />
          </Section>
        ))
      )}
    </>
  );
}
