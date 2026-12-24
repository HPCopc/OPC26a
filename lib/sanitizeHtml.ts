/**
 * sanitizeHtml.ts
 * Cleans admin-authored rich text before it is rendered with
 * dangerouslySetInnerHTML. Keeps the formatting the TipTap editor
 * (StarterKit + Link) produces and strips anything that can run script:
 * <script>, event handlers (onerror=...), javascript: URLs, iframes, etc.
 *
 * Uses sanitize-html rather than DOMPurify because most of these pages
 * render on the server, where DOMPurify would need jsdom.
 */

import sanitize from 'sanitize-html';
import { isSitePdfUrl } from './sitePdfPaths';
import { isExternalHref, isImageSrc } from './links';

export { isExternalHref, isImageSrc, safeHref } from './links';

const OPTIONS: sanitize.IOptions = {
  allowedTags: [
    'p', 'br', 'hr', 'span',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'code', 'pre', 'blockquote',
    'ul', 'ol', 'li',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'a', 'img',
  ],
  allowedAttributes: {
    a: ['href', 'target', 'rel'],
    img: ['src', 'alt', 'title'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  // Images: ones uploaded from the dashboard, or any https image.
  exclusiveFilter: (frame) =>
    frame.tag === 'img' && !isImageSrc(frame.attribs.src),
  transformTags: {
    // Uploaded PDFs and links to other sites open in a new tab (without a handle on this
    // window); links within the site stay in the same tab. Decided here
    // rather than in the editor, so older content follows the same rule.
    a: (tagName, attribs) => {
      const rest = { ...attribs };
      delete rest.target;
      delete rest.rel;
      if (isSitePdfUrl(attribs.href)) {
        return { tagName, attribs: { ...rest, target: '_blank', rel: 'noopener' } };
      }
      return isExternalHref(attribs.href)
        ? { tagName, attribs: { ...rest, target: '_blank', rel: 'noopener noreferrer nofollow' } }
        : { tagName, attribs: rest };
    },
  },
};

/** For text inside a card that is itself a link: keeps link text, drops the links. */
export function sanitizeHtmlWithoutLinks(html: string | null | undefined): string {
  if (!html) return '';
  return sanitize(html, { ...OPTIONS, allowedTags: ['p', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li'] });
}

export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  return sanitize(html, OPTIONS);
}
