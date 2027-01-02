import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '@/data/store';
import { axeViolations, renderWithProviders, screen, summarizeViolations } from '@/test';

import { isAppleMobile } from '../push/browserPush';
import { PreferencesPanel } from './PreferencesPanel';
import { PushDeviceSection } from './PushDeviceSection';

class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn((): Promise<NotificationPermission> => {
    FakeNotification.permission = 'granted';
    return Promise.resolve('granted');
  });
  readonly title: string;
  constructor(title: string) {
    this.title = title;
  }
}

describe('phone notifications (M2j.5)', () => {
  beforeEach(() => {
    FakeNotification.permission = 'default';
    vi.stubGlobal('Notification', FakeNotification);
    localStorage.removeItem('mdb.push.demoEndpoint');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('turns this device on in demo mode, sends a test and turns it off', async () => {
    const { user, container } = renderWithProviders(<PushDeviceSection />);
    expect(
      await screen.findByRole('heading', { name: 'Phone and desktop notifications' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Notifications are off for this device.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Turn on for this device' }));
    expect(await screen.findByRole('button', { name: 'Send a test notification' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Notifications are on for this device.');
    expect(db.list('pushDevices')).toHaveLength(1);
    expect(db.list('pushDevices')[0]?.id).toMatch(/^https:\/\/push\.example\.org\/demo\//);
    await user.click(screen.getByRole('button', { name: 'Send a test notification' }));
    expect(await screen.findByText('A test notification is on its way.')).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Turn off for this device' }));
    expect(
      await screen.findByRole('button', { name: 'Turn on for this device' }),
    ).toBeInTheDocument();
    expect(db.list('pushDevices')).toHaveLength(0);
  });

  it('tells a minor what a linked parent turned off (M2j decision 7)', async () => {
    db.upsert('minorPushControls', {
      id: 'u-member',
      allOff: false,
      offCategories: ['events', 'chapter'],
      updatedBy: 'u-parent',
      updatedAt: '2026-06-01T09:00:00.000Z',
    });
    const { container } = renderWithProviders(<PushDeviceSection />, { persona: 'active_member' });
    expect(
      await screen.findByText(/Your parent turned off phone notifications for: Events, Chapter/),
    ).toBeInTheDocument();
    expect(summarizeViolations(await axeViolations(container))).toEqual([]);
  });

  it('says chat messages always reach the phone, even when a parent turned everything off (owner 2027-01-02)', async () => {
    db.upsert('minorPushControls', {
      id: 'u-member',
      allOff: true,
      offCategories: [],
      updatedBy: 'u-parent',
      updatedAt: '2026-06-01T09:00:00.000Z',
    });
    renderWithProviders(<PushDeviceSection />, { persona: 'active_member' });
    expect(
      await screen.findByText(
        'Your parent turned off phone notifications for you. Chat messages, in-app notifications and e-mails continue.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Important posts and chat messages always reach you, even with the switches off.',
      ),
    ).toBeInTheDocument();
  });

  it('says so when the browser blocks notifications', async () => {
    FakeNotification.requestPermission.mockResolvedValueOnce('denied');
    const { user } = renderWithProviders(<PushDeviceSection />);
    await user.click(await screen.findByRole('button', { name: 'Turn on for this device' }));
    expect(await screen.findByText(/Notifications are blocked for this site/)).toBeInTheDocument();
    expect(db.list('pushDevices')).toHaveLength(0);
  });

  it('shows the Home Screen steps on an iPhone outside the installed app, in Bulgarian', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
    );
    renderWithProviders(<PushDeviceSection />, { lang: 'bg' });
    expect(
      await screen.findByText('На iPhone и iPad първо добави приложението към началния екран'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Включи за това устройство' }),
    ).not.toBeInTheDocument();
  });

  it('recognises iPadOS by its touch screen', () => {
    expect(
      isAppleMobile({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isAppleMobile({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });

  it('offers a phone switch per category next to email, none for chat, with the defaults', async () => {
    renderWithProviders(<PreferencesPanel />);
    expect(
      await screen.findByRole('switch', { name: 'Phone notifications for Announcements' }),
    ).toBeChecked();
    // owner 2026-12-28: on by default in every category with a phone switch
    expect(screen.getByRole('switch', { name: 'Phone notifications for Resources' })).toBeChecked();
    expect(
      screen.queryByRole('switch', { name: /Phone notifications for Chat/ }),
    ).not.toBeInTheDocument();
  });
});
