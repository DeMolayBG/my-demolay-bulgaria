import photo from '@demolay-bg/brand/photos/vitosha-from-sofia.jpg';
import { ActionLink } from '@web/components/blocks/ActionLink';
import { CallToAction } from '@web/components/blocks/CallToAction';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { ChapterList } from '@web/components/data/ChapterList';
import { LatestNews } from '@web/components/data/LatestNews';
import { NextEvents } from '@web/components/data/NextEvents';
import { dictionary } from '@web/i18n';
import { contentSection, loadContent } from '@web/lib/content';
import { Blocks, ctaText, DraftBar, leadText } from '@web/lib/contentView';
import { pageLang } from '@web/lib/pageLang';
import { href } from '@web/lib/routes';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]'>) {
  const lang = await pageLang(params);
  const { description } = loadContent('home', lang);
  return pageMetadata(lang, '/', { description });
}

export default async function Page({ params }: PageProps<'/[lang]'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang);
  const content = loadContent('home', lang);
  const what = contentSection(content, 'what');
  const who = contentSection(content, 'who');
  const join = contentSection(content, 'join');
  const cta = contentSection(content, 'cta');
  const joinLink = { href: href(lang, '/join'), label: t.nav.join };
  const parentsLink = { href: href(lang, '/parents'), label: t.footer.parents };
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero
        size="home"
        image={photo}
        title={content.title}
        lead={leadText(content)}
        actions={
          <>
            <ActionLink href={joinLink.href}>{joinLink.label}</ActionLink>
            <ActionLink href={parentsLink.href} variant="onDark">
              {parentsLink.label}
            </ActionLink>
          </>
        }
      />
      <Section title={what.title} layout="split">
        <Prose>
          <Blocks blocks={what.blocks} />
        </Prose>
      </Section>
      <Section title={who.title} layout="split" tone="paper">
        <Prose>
          <Blocks blocks={who.blocks} />
        </Prose>
      </Section>
      <Section title={join.title} layout="split">
        <Prose>
          <Blocks blocks={join.blocks} />
          <ol>
            {join.items.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <Blocks blocks={step.blocks} />
              </li>
            ))}
          </ol>
        </Prose>
      </Section>
      <LatestNews lang={lang} />
      <NextEvents lang={lang} />
      <ChapterList lang={lang} />
      <CallToAction
        title={cta.title}
        text={ctaText(cta.blocks)}
        action={joinLink}
        secondary={parentsLink}
      />
    </>
  );
}
