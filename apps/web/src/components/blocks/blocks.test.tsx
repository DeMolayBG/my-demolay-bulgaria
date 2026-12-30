import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { dictionary } from '@web/i18n';
import { LANGS } from '@web/lib/routes';
import { axeViolations } from '@web/test/a11y';

import { ActionLink } from './ActionLink';
import { CallToAction } from './CallToAction';
import { Card, CardGrid } from './CardGrid';
import { FactCard } from './FactCard';
import { Hero } from './Hero';
import { Notice } from './Notice';
import { Prose } from './Prose';
import { QuestionList } from './QuestionList';
import { Section } from './Section';
import { SevenBars } from './SevenBars';

describe.each(LANGS)('building blocks in %s', (lang) => {
  const t = dictionary(lang);
  const title = t.common.siteName;
  const text = t.common.description;

  async function check(ui: React.ReactElement) {
    const view = render(<main lang={lang}>{ui}</main>);
    expect(await axeViolations(view.container)).toEqual([]);
    return view;
  }

  it('hero: one h1, a lead, actions and a picture that is decoration', async () => {
    const { container } = await check(
      <Hero
        title={title}
        lead={text}
        size="home"
        image="/photo.jpg"
        actions={<ActionLink href={`/${lang}/join`}>{t.nav.join}</ActionLink>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.nav.join })).toHaveAttribute('href', `/${lang}/join`);
    expect(container.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('section: a region named by its title, or a plain band', async () => {
    const { container } = await check(
      <>
        <Section title={title} intro={text} layout="split" tone="paper">
          <p>{text}</p>
        </Section>
        <Section>
          <p>{text}</p>
        </Section>
      </>,
    );
    expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
    expect(container.querySelectorAll('section')).toHaveLength(2);
  });

  it('card grid: a list, with the title as the link of a linked card', async () => {
    await check(
      <CardGrid columns={4}>
        <Card title={title} href={`/${lang}/chapters`} meta={t.footer.tagline}>
          {text}
        </Card>
        <Card title={t.nav.about} headingLevel={2} />
      </CardGrid>,
    );
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('link', { name: title })).toHaveAttribute('href', `/${lang}/chapters`);
  });

  it('fact card: the figure, what it counts and its source', async () => {
    await check(<FactCard value="500+" label={title} note={text} />);
    expect(screen.getByText('500+')).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('call to action: one main action and an optional second', async () => {
    await check(
      <CallToAction
        title={title}
        text={text}
        action={{ href: `/${lang}/join`, label: t.nav.join }}
        secondary={{ href: `/${lang}/parents`, label: t.footer.parents }}
      />,
    );
    expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('prose: renders its elements', async () => {
    await check(
      <Prose>
        <h2>{title}</h2>
        <p>{text}</p>
      </Prose>,
    );
    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
  });

  it('question list: native details that start closed', async () => {
    const { container } = await check(
      <QuestionList items={[{ question: title, answer: <p>{text}</p> }]} />,
    );
    expect(container.querySelector('details')).not.toHaveAttribute('open');
    expect(screen.getByText(title)).toBeInTheDocument();
  });

  it('notice: announced only when it is live', async () => {
    await check(
      <>
        <Notice tone="draft" title={t.common.draft} />
        <Notice tone="error" live>
          {t.common.unavailable}
        </Notice>
        <Notice tone="success" live>
          {text}
        </Notice>
      </>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(t.common.unavailable);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('seven bars are seven and silent', async () => {
    await check(<SevenBars />);
    const bars = screen.getByTestId('seven-bars');
    expect(bars.children).toHaveLength(7);
    expect(bars).toHaveAttribute('aria-hidden', 'true');
  });
});
