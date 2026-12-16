'use client';
/**
 * sitePdfs.ts
 * Admin dashboard actions on uploaded PDFs: list, upload, replace, change
 * who can open one, delete. See sitePdfPaths.ts for how they are stored.
 */

import { copy, list, remove, uploadData } from 'aws-amplify/storage';
import { isPdfId, pdfFolder, sitePdfUrl, type PdfAccess } from './sitePdfPaths';

export const MAX_PDF_BYTES = 25 * 1024 * 1024;

export type SitePdf = {
  id: string;
  url: string;          // /api/pdf/<id>, the address to put on pages
  name: string;         // "Market-Report-2026.pdf"
  access: PdfAccess;
  size?: number;
  lastModified?: Date;
  path: string;         // the current file
  allPaths: string[];   // normally just `path`; more if a clean-up failed
};

/** Why the file can't be uploaded, or null if it's fine. */
async function pdfFileProblem(file: File): Promise<string | null> {
  if (file.size > MAX_PDF_BYTES) return 'That PDF is over 25 MB. Please use a smaller one.';
  const start = await file.slice(0, 1024).text();
  if (!/\.pdf$/i.test(file.name) || !start.includes('%PDF-')) return 'Please choose a PDF file.';
  return null;
}

function storedName(file: File): string {
  const base = file.name
    .replace(/\.pdf$/i, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'document';
  return `${base}.pdf`;
}

function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
}

async function putPdf(path: string, file: File, onProgress?: (percent: number) => void) {
  await uploadData({
    path,
    data: file,
    options: {
      contentType: 'application/pdf',
      onProgress: ({ transferredBytes, totalBytes }) => {
        if (totalBytes) onProgress?.(Math.round((transferredBytes / totalBytes) * 100));
      },
    },
  }).result;
}

/** Every uploaded PDF, newest first. */
export async function listSitePdfs(): Promise<SitePdf[]> {
  const byId = new Map<string, SitePdf>();
  // Public first: if a half-finished change left a PDF in both folders,
  // anyone can open it, so that is what must be shown.
  for (const access of ['public', 'members'] as const) {
    const folder = pdfFolder(access);
    const { items } = await list({ path: folder, options: { listAll: true } });
    for (const item of items) {
      const [id, name, ...rest] = item.path.slice(folder.length).split('/');
      if (!isPdfId(id) || !name || rest.length) continue;
      const found = byId.get(id);
      if (found) {
        found.allPaths.push(item.path);
        const newer = (item.lastModified?.getTime() ?? 0) > (found.lastModified?.getTime() ?? 0);
        if (found.access === access && newer) {
          Object.assign(found, { name, path: item.path, size: item.size, lastModified: item.lastModified });
        }
        continue;
      }
      byId.set(id, {
        id, name, access, url: sitePdfUrl(id),
        size: item.size, lastModified: item.lastModified,
        path: item.path, allPaths: [item.path],
      });
    }
  }
  return [...byId.values()].sort((a, b) => (b.lastModified?.getTime() ?? 0) - (a.lastModified?.getTime() ?? 0));
}

export async function uploadSitePdf(
  file: File, access: PdfAccess, onProgress?: (percent: number) => void,
): Promise<SitePdf> {
  const problem = await pdfFileProblem(file);
  if (problem) throw new Error(problem);
  const id = newId();
  const name = storedName(file);
  const path = `${pdfFolder(access)}${id}/${name}`;
  await putPdf(path, file, onProgress);
  return { id, name, access, url: sitePdfUrl(id), size: file.size, lastModified: new Date(), path, allPaths: [path] };
}

/** Swap the file behind a PDF; every page linking to it gets the new one. */
export async function replaceSitePdf(pdf: SitePdf, file: File, onProgress?: (percent: number) => void) {
  const problem = await pdfFileProblem(file);
  if (problem) throw new Error(problem);
  const path = `${pdfFolder(pdf.access)}${pdf.id}/${storedName(file)}`;
  await putPdf(path, file, onProgress);
  for (const old of pdf.allPaths) if (old !== path) await remove({ path: old });
}

/** Change who can open a PDF, keeping its address. */
export async function setSitePdfAccess(pdf: SitePdf, access: PdfAccess) {
  const path = `${pdfFolder(access)}${pdf.id}/${pdf.name}`;
  if (path !== pdf.path) {
    await copy({ source: { path: pdf.path }, destination: { path } });
  }
  for (const old of pdf.allPaths) if (old !== path) await remove({ path: old });
}

export async function deleteSitePdf(pdf: SitePdf) {
  for (const path of pdf.allPaths) await remove({ path });
}

export function formatFileSize(bytes?: number) {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
