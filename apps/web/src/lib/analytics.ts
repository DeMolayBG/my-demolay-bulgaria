/**
 * Vercel Web Analytics, the site's visitor statistics, and Vercel Speed Insights, which measures how
 * fast its pages load. Vercel serves the scripts and takes the records on the site's own address:
 * under `/_vercel`, or under paths it makes up at each build and passes in the setting below. None of
 * these is a page, so `unknownAddress` must let them through.
 */
export function isAnalyticsAddress(pathname: string): boolean {
  return (
    pathname.startsWith('/_vercel/insights/') ||
    pathname.startsWith('/_vercel/speed-insights/') ||
    buildPaths().includes(pathname)
  );
}

/** The setting's name is written out because Next.js puts its value in at build time. */
function buildPaths(): string[] {
  const setting = process.env.NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG;
  if (!setting) return [];
  try {
    const { analytics, speedInsights } = JSON.parse(setting) as Record<string, object | undefined>;
    return (
      [analytics, speedInsights]
        .flatMap((tool): unknown[] => Object.values(tool ?? {}))
        .filter((value) => typeof value === 'string')
        // Both packages add the first slash when Vercel leaves it out.
        .map((value) => (value.startsWith('/') ? value : `/${value}`))
    );
  } catch {
    return [];
  }
}
