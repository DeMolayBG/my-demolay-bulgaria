import { Hero } from '@web/components/blocks/Hero';
import { Notice } from '@web/components/blocks/Notice';
import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { webEnv } from '@web/lib/env';
import { pageLang } from '@web/lib/pageLang';
import { publicData } from '@web/lib/publicData';
import { localized } from '@web/lib/publicFormat';
import { FACEBOOK_URL, pageMetadata } from '@web/lib/seo';

import { EnquiryForm } from './EnquiryForm';

type Props = PageProps<'/[lang]/join'>;

export async function generateMetadata({ params }: Props) {
  const lang = await pageLang(params);
  const t = dictionary(lang).join;
  return pageMetadata(lang, '/join', { title: t.title, description: t.lead });
}

export default async function Page({ params, searchParams }: Props) {
  const lang = await pageLang(params);
  const t = dictionary(lang).join;
  const { chapter: wanted } = await searchParams;
  const {
    NEXT_PUBLIC_ENQUIRY_URL: url,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: siteKey,
    NEXT_PUBLIC_MEMBER_URL: memberUrl,
  } = webEnv();
  const read = url ? await publicData().chapters() : undefined;
  const chapters = (read?.ok ? read.data : []).map((chapter) => ({
    id: chapter.id,
    slug: chapter.slug,
    label: `${localized(lang, chapter, 'city')} · ${localized(lang, chapter, 'name')}`,
  }));

  return (
    <>
      <Hero title={t.title} lead={t.lead} />
      <Section>
        <div className="max-w-[36rem]">
          {url ? (
            <>
              <noscript>
                <Notice tone="warning">
                  <p>{t.noScript}</p>
                  <p className="mt-2">
                    <a href={FACEBOOK_URL} rel="noreferrer" className="font-bold underline">
                      {t.noScriptFacebook}
                    </a>
                  </p>
                </Notice>
              </noscript>
              {read?.ok === false ? (
                <div className="mb-6">
                  <Notice tone="warning">
                    <p>{t.chaptersUnavailable}</p>
                  </Notice>
                </div>
              ) : null}
              <EnquiryForm
                lang={lang}
                t={t}
                url={url}
                chapters={chapters}
                chapterId={chapters.find((chapter) => chapter.slug === wanted)?.id}
                siteKey={siteKey}
                memberUrl={memberUrl}
              />
            </>
          ) : (
            <Notice>
              <p>{t.closed}</p>
            </Notice>
          )}
        </div>
      </Section>
    </>
  );
}
