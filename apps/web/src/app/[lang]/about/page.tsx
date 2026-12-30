import { FactCard } from '@web/components/blocks/FactCard';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { contentSection, loadContent } from '@web/lib/content';
import { Blocks, ctaText, DraftBar, leadText } from '@web/lib/contentView';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/about'>) {
  const lang = await pageLang(params);
  const { title, description } = loadContent('about', lang);
  return pageMetadata(lang, '/about', { title, description });
}

export default async function Page({ params }: PageProps<'/[lang]/about'>) {
  const lang = await pageLang(params);
  const content = loadContent('about', lang);
  const history = contentSection(content, 'history');
  const precepts = contentSection(content, 'precepts');
  const chapter = contentSection(content, 'chapter');
  const international = contentSection(content, 'international');
  const growth = contentSection(content, 'growth');
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero title={content.title} lead={leadText(content)} />
      <Section title={history.title} layout="split">
        <Prose>
          <Blocks blocks={history.blocks} />
        </Prose>
      </Section>
      <Section title={precepts.title} layout="split" tone="paper">
        <Prose>
          <Blocks blocks={precepts.blocks} />
          <ol>
            {precepts.items.map((precept) => (
              <li key={precept.title}>
                <h3>{precept.title}</h3>
                <Blocks blocks={precept.blocks} />
              </li>
            ))}
          </ol>
        </Prose>
      </Section>
      <Section title={chapter.title} layout="split">
        <Prose>
          <Blocks blocks={chapter.blocks} />
        </Prose>
      </Section>
      <Section title={international.title} layout="split" tone="paper">
        <Prose>
          <Blocks blocks={international.blocks} />
        </Prose>
      </Section>
      <Section title={growth.title} layout="split">
        <div className="grid max-w-[24rem] gap-4">
          {growth.items.map((figure) => (
            <FactCard
              key={figure.title}
              value={figure.title}
              label={ctaText(figure.blocks) ?? ''}
            />
          ))}
        </div>
      </Section>
    </>
  );
}
