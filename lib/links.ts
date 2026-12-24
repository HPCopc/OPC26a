/**
 * links.ts
 * Checks for admin-entered links and image addresses. Kept apart from
 * sanitizeHtml.ts so browser code can use them without the sanitizer.
 */

import { isSiteImageUrl } from './siteImagePaths';

/**
 * An image address that's safe to show: one uploaded from the dashboard
 * (/api/image/site-images/...) or any https URL.
 */
export function isImageSrc(src: string | null | undefined): boolean {
  if (!src) return false;
  if (isSiteImageUrl(src)) return true;
  // A picture in the site's own public folder, e.g. /drop1.png
  if (/^\/[A-Za-z0-9][A-Za-z0-9._\/-]*\.(png|jpe?g|gif|webp|svg)$/i.test(src) && !src.includes('..')) return true;
  try {
    return new URL(src).protocol === 'https:';
  } catch {
    return false;
  }
}

/** http(s) links leave the site; paths, anchors, mailto: and tel: don't. */
export function isExternalHref(href: string | null | undefined): boolean {
  return !!href && /^https?:\/\//i.test(href.trim());
}

/**
 * An admin-entered link (buttons, box headers) if it's safe to render:
 * a site path ("/contact"), an anchor, or an http(s)/mailto/tel URL.
 * Anything else (javascript:, "//evil.com") comes back as null.
 */
export function safeHref(href: string | null | undefined): string | null {
  const h = href?.trim();
  if (!h) return null;
  if (h.startsWith('//') || h.startsWith('/\\')) return null; // protocol-relative
  if (h.startsWith('/') || h.startsWith('#')) return h;
  return /^(https?:\/\/|mailto:|tel:)/i.test(h) ? h : null;
}
