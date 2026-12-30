import { FOUNDATION_PAYMENT_DETAILS } from '@demolay-bg/domain/foundation';
import { ActionLink } from '@web/components/blocks/ActionLink';
import { Hero } from '@web/components/blocks/Hero';
import { Prose } from '@web/components/blocks/Prose';
import { Section } from '@web/components/blocks/Section';
import { dictionary } from '@web/i18n';
import { contentSection, loadContent } from '@web/lib/content';
import { Blocks, DraftBar, leadText } from '@web/lib/contentView';
import { webEnv } from '@web/lib/env';
import { pageLang } from '@web/lib/pageLang';
import { pageMetadata } from '@web/lib/seo';

import { CopyButton } from './CopyButton';

export async function generateMetadata({ params }: PageProps<'/[lang]/donate'>) {
  const lang = await pageLang(params);
  const { title, description } = loadContent('donate', lang);
  return pageMetadata(lang, '/donate', { title, description });
}

export default async function Page({ params }: PageProps<'/[lang]/donate'>) {
  const lang = await pageLang(params);
  const t = dictionary(lang).donate;
  const content = loadContent('donate', lang);
  const transfer = contentSection(content, 'transfer');
  const cards = contentSection(content, 'cards');
  const use = contentSection(content, 'use');
  const members = contentSection(content, 'members');
  const { NEXT_PUBLIC_MEMBER_URL: memberUrl } = webEnv();
  const { holder, iban, bic } = FOUNDATION_PAYMENT_DETAILS;
  const details = [
    // The holder's name and the reference are Bulgarian in both languages: the bank reads them.
    { term: t.holder, value: holder, lang: 'bg' },
    // Grouped in fours for the eye; the button copies it without spaces.
    { term: t.iban, value: iban.replace(/(.{4})(?!$)/g, '$1 ') },
    { term: t.bic, value: bic },
    { term: t.reference, value: t.referenceValue, lang: 'bg' },
  ];
  return (
    <>
      <DraftBar lang={lang} content={content} />
      <Hero title={content.title} lead={leadText(content)} />
      <Section title={transfer.title} layout="split">
        <Prose>
          <Blocks blocks={transfer.blocks} />
        </Prose>
        <dl className="mt-6 max-w-[36rem] rounded-lg border border-border bg-card px-5 py-2">
          {details.map((row) => (
            <div key={row.term} className="border-b border-border py-3 last:border-b-0">
              <dt className="text-sm text-muted-foreground">{row.term}</dt>
              <dd className="mt-1 text-lg font-bold break-words" lang={row.lang}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
        <CopyButton value={iban} label={t.copy} copied={t.copied} failed={t.copyFailed} />
      </Section>
      <Section title={cards.title} layout="split" tone="paper">
        <Prose>
          <Blocks blocks={cards.blocks} />
        </Prose>
      </Section>
      <Section title={use.title} layout="split">
        <Prose>
          <Blocks blocks={use.blocks} />
        </Prose>
      </Section>
      {memberUrl ? (
        <Section title={members.title} layout="split" tone="paper">
          <Prose>
            <Blocks blocks={members.blocks} />
          </Prose>
          <ActionLink href={`${memberUrl}/donate`} variant="secondary" className="mt-6">
            {t.member}
          </ActionLink>
        </Section>
      ) : null}
    </>
  );
}
