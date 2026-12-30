import { foundationAddressLine, FOUNDATION_RECEIPT_IDENTITY } from '@demolay-bg/domain/foundation';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { loadContent } from '@web/lib/content';
import { Blocks, DraftBar, leadText } from '@web/lib/contentView';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

export async function generateMetadata({ params }: PageProps<'/[lang]/privacy'>) {
  const lang = await pageLang(params);
  const { title, description } = loadContent('privacy', lang);
  return pageMetadata(lang, '/privacy', { title, description });
}

export default async function Page({ params }: PageProps<'/[lang]/privacy'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang).privacy;
  const content = loadContent('privacy', lang);
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero title={content.title} lead={leadText(content)} />
      <Section>
        <Prose>
          {content.sections.map((section) => (
            <div key={section.id} className="mt-10 first:mt-0 first:[&>h2]:mt-0">
              <h2>{section.title}</h2>
              <Blocks blocks={section.blocks} />
              {section.id === 'controller' ? (
                <p>
                  {t.registration}: {FOUNDATION_RECEIPT_IDENTITY.registrationNumber}
                  <br />
                  {t.address}: <span lang="bg">{foundationAddressLine()}</span>
                </p>
              ) : null}
            </div>
          ))}
        </Prose>
      </Section>
    </>
  );
}
