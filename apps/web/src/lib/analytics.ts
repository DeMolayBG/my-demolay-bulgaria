/**
 * Vercel Web Analytics, the site's visitor statistics. Vercel serves the script and takes the counts
 * on the site's own address: under `/_vercel/insights`, or under a path it makes up at each build and
 * passes in the setting below. Neither is a page, so `unknownAddress` must let both through.
 */
export function isAnalyticsAddress(pathname: string): boolean {
  return pathname.startsWith('/_vercel/insights/') || buildPaths().includes(pathname);
}

/** The setting's name is written out because Next.js puts its value in at build time. */
function buildPaths(): unknown[] {
  const setting = process.env.NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG;
  if (!setting) return [];
  try {
    const { analytics } = JSON.parse(setting) as { analytics?: Record<string, unknown> };
    return Object.values(analytics ?? {});
  } catch {
    return [];
  }
}
