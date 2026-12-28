/**
 * A small in-repo user-agent parser for the usage analytics (M2g.7): the browser family with its
 * system, and a device class. The raw user-agent string is never stored or logged; only these two
 * short values are.
 */

export type DeviceClass = 'phone' | 'tablet' | 'desktop' | 'other';

export interface UserAgentSummary {
  /** For example "Chrome · Android"; at most 40 characters. */
  family: string;
  device: DeviceClass;
}

const BROWSERS: Array<[RegExp, string]> = [
  [/\bEdg(?:e|A|iOS)?\//, 'Edge'],
  [/\b(?:OPR|Opera)\//, 'Opera'],
  [/\bSamsungBrowser\//, 'Samsung Internet'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS|Chromium)\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];

const SYSTEMS: Array<[RegExp, string]> = [
  [/\b(?:iPhone|iPad|iPod)\b/, 'iOS'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bCrOS\b/, 'ChromeOS'],
  [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
  [/\bLinux\b/, 'Linux'],
];

export function parseUserAgent(ua: string | null | undefined): UserAgentSummary {
  const text = (ua ?? '').slice(0, 512);
  if (text.trim() === '') return { family: 'Other', device: 'other' };
  const browser = BROWSERS.find(([pattern]) => pattern.test(text))?.[1] ?? 'Other';
  const system = SYSTEMS.find(([pattern]) => pattern.test(text))?.[1];
  let device: DeviceClass = 'other';
  if (/\biPad\b|\bTablet\b/.test(text) || (/\bAndroid\b/.test(text) && !/\bMobile\b/.test(text))) {
    device = 'tablet';
  } else if (/\bMobi|\biPhone\b|\biPod\b|\bAndroid\b/.test(text)) {
    device = 'phone';
  } else if (/\bWindows\b|\bMacintosh\b|\bX11\b|\bCrOS\b|\bLinux\b/.test(text)) {
    device = 'desktop';
  }
  return { family: (system ? `${browser} · ${system}` : browser).slice(0, 40), device };
}
