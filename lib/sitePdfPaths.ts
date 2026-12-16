/**
 * sitePdfPaths.ts
 * Addresses of PDFs admins upload from the dashboard. A PDF is stored at
 *   site-pdfs/<public|members>/<id>/<name>.pdf
 * and pages link to /api/pdf/<id>. The id never changes, so replacing the
 * file or changing who can open it keeps every link working.
 * Safe to import on the server and client.
 */

export type PdfAccess = 'public' | 'members';

const SITE_PDF_ROUTE = '/api/pdf/';

export function isPdfId(id: string): boolean {
  return /^[0-9a-f]{24}$/.test(id);
}

export function pdfFolder(access: PdfAccess): string {
  return `site-pdfs/${access}/`;
}

export function sitePdfUrl(id: string): string {
  return SITE_PDF_ROUTE + id;
}

/** A site address like "/api/pdf/3f2a…". */
export function isSitePdfUrl(url: string | null | undefined): url is string {
  return !!url && url.startsWith(SITE_PDF_ROUTE) && isPdfId(url.slice(SITE_PDF_ROUTE.length));
}
