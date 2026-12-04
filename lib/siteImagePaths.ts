/**
 * siteImagePaths.ts
 * Addresses of images admins upload from the dashboard. Each is stored in
 * the site-images/ folder of the storage bucket and shown on the site at
 * /api/image/site-images/<file>. Safe to import on the server and client.
 */

export const SITE_IMAGE_PREFIX = 'site-images/';
export const SITE_IMAGE_ROUTE = '/api/image/';

/** A bucket path like "site-images/1733300000-ab12cd-chart.png". */
export function isSiteImagePath(path: string): boolean {
  return /^site-images\/[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(path) && !path.includes('..');
}

/** A site address like "/api/image/site-images/....png". */
export function isSiteImageUrl(url: string | null | undefined): boolean {
  return !!url && url.startsWith(SITE_IMAGE_ROUTE) && isSiteImagePath(url.slice(SITE_IMAGE_ROUTE.length));
}

export function siteImageUrl(path: string): string {
  return SITE_IMAGE_ROUTE + path;
}
