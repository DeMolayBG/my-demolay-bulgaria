import { describe, expect, it, vi } from 'vitest';

import { detectIosRoute } from '@/features/shell/pwa/usePwaInstall';
import { axeViolations, renderWithProviders, screen, summarizeViolations } from '@/test';

import { InstallSteps } from './InstallSteps';

const IOS_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
const IOS_CHROME_NEW =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1';
const IOS_CHROME_OLD =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/108.0 Mobile/15E148 Safari/604.1';
const IOS_FIREFOX =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/120.0 Mobile/15E148 Safari/605.1.15';

const pwa = (over: Partial<Parameters<typeof InstallSteps>[0]['pwa']> = {}) => ({
  platform: 'ios' as const,
  iosRoute: 'safari' as const,
  canPrompt: false,
  promptInstall: vi.fn(() => Promise.resolve('accepted' as const)),
  ...over,
});

describe('detectIosRoute', () => {
  it('tells Safari, Chrome with Share (iOS 16.4+) and the browsers that go through Safari apart', () => {
    expect(detectIosRoute(IOS_SAFARI)).toBe('safari');
    expect(detectIosRoute(IOS_CHROME_NEW)).toBe('chrome');
    expect(detectIosRoute(IOS_CHROME_OLD)).toBe('other');
    expect(detectIosRoute(IOS_FIREFOX)).toBe('other');
  });
});

describe('InstallSteps', () => {
  it('gives the four Safari steps in Bulgarian, with the Share icon, accessibly', async () => {
    const { container } = renderWithProviders(<InstallSteps pwa={pwa()} />, { lang: 'bg' });
    const steps = screen.getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[0]).toHaveTextContent('Натисни бутона „Сподели“');
    expect(steps[1]).toHaveTextContent('„Добави към началния екран“');
    expect(steps[2]).toHaveTextContent('натисни „Добави“ горе вдясно.');
    expect(steps[0]).toHaveTextContent('трите точки (•••)');
    expect(screen.getByTestId('ios-share-icon')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('addresses parents with вие', () => {
    renderWithProviders(<InstallSteps pwa={pwa()} formal />, { lang: 'bg' });
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Натиснете бутона „Сподели“');
  });

  it('sends another iOS browser to Safari first, with a copy-link button', () => {
    renderWithProviders(<InstallSteps pwa={pwa({ iosRoute: 'other' })} />, { lang: 'bg' });
    expect(screen.getByText(/само от Safari/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Копирай връзката' })).toBeInTheDocument();
  });

  it('uses Chrome’s own Share button on iOS 16.4 and later', () => {
    renderWithProviders(<InstallSteps pwa={pwa({ iosRoute: 'chrome' })} />, { lang: 'bg' });
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('адресната лента на Chrome');
  });

  it('installs in one tap where the browser offers it, with the manual steps below', async () => {
    const onAccepted = vi.fn();
    const promptInstall = vi.fn(() => Promise.resolve('accepted' as const));
    const { user } = renderWithProviders(
      <InstallSteps
        pwa={pwa({ platform: 'android', iosRoute: null, canPrompt: true, promptInstall })}
        onAccepted={onAccepted}
      />,
      { lang: 'bg' },
    );
    await user.click(screen.getByRole('button', { name: 'Инсталирай приложението' }));
    expect(promptInstall).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(onAccepted).toHaveBeenCalledOnce());
    expect(screen.getByText('Ако бутонът не работи, направи го ръчно:')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });
});
