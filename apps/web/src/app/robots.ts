import type { MetadataRoute } from 'next';

import { webEnv } from '@web/lib/env';
import { absoluteUrl } from '@web/lib/seo';

/** Read on request: only the production site lets search engines in (`SITE_INDEXABLE`). */
export const dynamic = 'force-dynamic';

export default function robots(): MetadataRoute.Robots {
  if (!webEnv().SITE_INDEXABLE) return { rules: { userAgent: '*', disallow: '/' } };
  return { rules: { userAgent: '*', allow: '/' }, sitemap: absoluteUrl('/sitemap.xml') };
}
