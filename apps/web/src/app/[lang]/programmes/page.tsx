import { Card, CardGrid } from '@web/components/blocks/CardGrid';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { contentSection, loadContent } from '@web/lib/content';
import { Blocks, DraftBar, leadText } from '@web/lib/contentView';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/programmes'>) {
  const lang = await pageLang(params);
  const { title, description } = loadContent('programmes', lang);
  return pageMetadata(lang, '/programmes', { title, description });
}

export default async function Page({ params }: PageProps<'/[lang]/programmes'>) {
  const lang = await pageLang(params);
  const content = loadContent('programmes', lang);
  const activities = contentSection(content, 'activities');
  const year = contentSection(content, 'year');
  const days = contentSection(content, 'days');
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero title={content.title} lead={leadText(content)} />
      <Section title={activities.title}>
        <CardGrid columns={2}>
          {activities.items.map((activity) => (
            <Card key={activity.title} title={activity.title}>
              <Blocks blocks={activity.blocks} />
            </Card>
          ))}
        </CardGrid>
      </Section>
      <Section title={year.title} layout="split" tone="paper">
        <Prose>
          <Blocks blocks={year.blocks} />
        </Prose>
      </Section>
      <Section title={days.title} layout="split">
        <Prose>
          <Blocks blocks={days.blocks} />
          <ol>
            {days.items.map((day) => (
              <li key={day.title}>
                <h3>{day.title}</h3>
                <Blocks blocks={day.blocks} />
              </li>
            ))}
          </ol>
        </Prose>
      </Section>
    </>
  );
}
