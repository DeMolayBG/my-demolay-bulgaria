import type { PushSubscriptionInput } from '@/domain';
import { env } from '@/lib/env';

/**
 * The browser side of phone notifications (M2j.5). With the mock data source (demo mode) nothing
 * leaves the browser: the device gets a fictional endpoint, and the test shows a local notification.
 */

export type PushSupport =
  /** Web Push works here. */
  | 'supported'
  /** iPhone or iPad in the browser: Apple needs the app on the Home Screen first (iOS 16.4+). */
  | 'ios-home-screen'
  /** This browser cannot show notifications from the app. */
  | 'unsupported';

const DEMO_ENDPOINT_KEY = 'mdb.push.demoEndpoint';

interface PushEnvironment {
  userAgent: string;
  maxTouchPoints: number;
  standalone: boolean;
  hasPush: boolean;
}

function currentEnvironment(): PushEnvironment {
  const nav = globalThis.navigator as (Navigator & { standalone?: boolean }) | undefined;
  return {
    userAgent: nav?.userAgent ?? '',
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    standalone:
      nav?.standalone === true ||
      (typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(display-mode: standalone)').matches),
    hasPush:
      !!nav &&
      'serviceWorker' in nav &&
      'PushManager' in globalThis &&
      'Notification' in globalThis,
  };
}

/** iPadOS reports itself as a Mac; a touch screen gives it away. */
export function isAppleMobile(environment: Pick<PushEnvironment, 'userAgent' | 'maxTouchPoints'>) {
  return (
    /iPhone|iPad|iPod/.test(environment.userAgent) ||
    (/Macintosh/.test(environment.userAgent) && environment.maxTouchPoints > 1)
  );
}

export function pushSupport(environment: PushEnvironment = currentEnvironment()): PushSupport {
  if (isAppleMobile(environment) && !environment.standalone) return 'ios-home-screen';
  if (env.dataSource === 'mock') return 'Notification' in globalThis ? 'supported' : 'unsupported';
  return environment.hasPush ? 'supported' : 'unsupported';
}

/** The VAPID key as the browser takes it. */
function applicationServerKey(base64Url: string): Uint8Array<ArrayBuffer> {
  const normal = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normal + '='.repeat((4 - (normal.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The endpoint of this device, or null when it has no subscription. */
export async function currentEndpoint(): Promise<string | null> {
  if (env.dataSource === 'mock') return globalThis.localStorage?.getItem(DEMO_ENDPOINT_KEY) ?? null;
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  return subscription?.endpoint ?? null;
}

export class PushPermissionError extends Error {
  readonly reason: 'denied' | 'notConfigured' | 'unsupported';
  constructor(reason: 'denied' | 'notConfigured' | 'unsupported') {
    super(reason);
    this.reason = reason;
  }
}

/** Asks for the permission and subscribes this device; the caller registers the result. */
export async function subscribeDevice(): Promise<PushSubscriptionInput> {
  const userAgent = navigator.userAgent.slice(0, 200);
  if ('Notification' in globalThis) {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new PushPermissionError('denied');
  } else if (env.dataSource !== 'mock') {
    throw new PushPermissionError('unsupported');
  }
  if (env.dataSource === 'mock') {
    const endpoint = `https://push.example.org/demo/${crypto.randomUUID()}`;
    globalThis.localStorage?.setItem(DEMO_ENDPOINT_KEY, endpoint);
    return { endpoint, p256dh: 'demo', auth: 'demo', userAgent };
  }
  if (!env.vapidPublicKey) throw new PushPermissionError('notConfigured');
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey(env.vapidPublicKey),
  });
  const json = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    p256dh: json.keys?.p256dh ?? '',
    auth: json.keys?.auth ?? '',
    userAgent,
  };
}

/** Removes this device's subscription in the browser; returns the endpoint to unregister. */
export async function unsubscribeDevice(): Promise<string | null> {
  if (env.dataSource === 'mock') {
    const endpoint = globalThis.localStorage?.getItem(DEMO_ENDPOINT_KEY) ?? null;
    globalThis.localStorage?.removeItem(DEMO_ENDPOINT_KEY);
    return endpoint;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return null;
  await subscription.unsubscribe();
  return subscription.endpoint;
}

/** Demo mode: the test notification shown on this device, through the service worker when there is one. */
export async function showLocalNotification(title: string): Promise<void> {
  if (!('Notification' in globalThis) || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration) {
    await registration.showNotification(title, { data: { link: '/notifications' } });
    return;
  }
  new Notification(title);
}
