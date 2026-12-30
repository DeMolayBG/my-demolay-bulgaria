import { CallToAction } from '@web/components/blocks/CallToAction';
import { FactCard } from '@web/components/blocks/FactCard';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { contentSection, loadContent } from '@web/lib/content';
import { Blocks, ctaText, DraftBar, leadText } from '@web/lib/contentView';
import { pageLang } from '@web/lib/pageLang';
import { href } from '@web/lib/routes';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/charity'>) {
  const lang = await pageLang(params);
  const { title, description } = loadContent('charity', lang);
  return pageMetadata(lang, '/charity', { title, description });
}

export default async function Page({ params }: PageProps<'/[lang]/charity'>) {
  const lang = await pageLang(params);
  const content = loadContent('charity', lang);
  const service = contentSection(content, 'service');
  const foundation = contentSection(content, 'foundation');
  const figures = contentSection(content, 'figures');
  const cta = contentSection(content, 'cta');
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero title={content.title} lead={leadText(content)} />
      <Section title={service.title} layout="split">
        <Prose>
          <Blocks blocks={service.blocks} />
        </Prose>
      </Section>
      <Section title={foundation.title} layout="split" tone="paper">
        <Prose>
          <Blocks blocks={foundation.blocks} />
        </Prose>
      </Section>
      <Section title={figures.title} layout="split">
        <div className="grid gap-4 min-[480px]:grid-cols-2">
          {figures.items.map((figure) => (
            <FactCard
              key={figure.title}
              value={figure.title}
              label={ctaText(figure.blocks) ?? ''}
            />
          ))}
        </div>
      </Section>
      <CallToAction
        title={cta.title}
        text={ctaText(cta.blocks)}
        action={{ href: href(lang, '/donate'), label: dictionary(lang).charity.donate }}
      />
    </>
  );
}
