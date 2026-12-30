import { CallToAction } from '@web/components/blocks/CallToAction';
import { Hero } from '@web/components/blocks/Hero';
import { QuestionList } from '@web/components/blocks/QuestionList';
import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { contentSection, loadContent } from '@web/lib/content';
import { Blocks, ctaText, DraftBar, leadText } from '@web/lib/contentView';
import { pageLang } from '@web/lib/pageLang';
import { href } from '@web/lib/routes';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/parents'>) {
  const lang = await pageLang(params);
  const { title, description } = loadContent('parents', lang);
  return pageMetadata(lang, '/parents', { title, description });
}

export default async function Page({ params }: PageProps<'/[lang]/parents'>) {
  const lang = await pageLang(params);
  const content = loadContent('parents', lang);
  const questions = contentSection(content, 'questions');
  const cta = contentSection(content, 'cta');
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero title={content.title} lead={leadText(content)} />
      <Section title={questions.title} layout="split">
        <QuestionList
          items={questions.items.map((item) => ({
            question: item.title,
            answer: (
              <div className="space-y-4">
                <Blocks blocks={item.blocks} />
              </div>
            ),
          }))}
        />
      </Section>
      <CallToAction
        title={cta.title}
        text={ctaText(cta.blocks)}
        action={{ href: href(lang, '/join'), label: dictionary(lang).parents.ask }}
      />
    </>
  );
}
