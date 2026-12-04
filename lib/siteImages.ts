'use client';
/**
 * siteImages.ts
 * Uploads an image from the admin dashboard to the site-images/ folder
 * and returns the address pages should use for it.
 */

import { list, uploadData } from 'aws-amplify/storage';
import { SITE_IMAGE_PREFIX, siteImageUrl } from './siteImagePaths';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Why the file can't be uploaded, or null if it's fine. */
export function imageFileProblem(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return 'Please choose a JPG, PNG, GIF or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'That image is over 10 MB. Please use a smaller one.';
  return null;
}

export type UploadResult = {
  url: string;       // /api/image/... address to put on the page
  reused: boolean;   // true: the same picture was already uploaded, so that one is used
};

/**
 * Fingerprint of the file's contents (first 32 hex digits of SHA-256), or
 * null where the browser doesn't offer it (only on https and localhost).
 */
async function fingerprint(file: File): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Uploads the file, unless the exact same picture (same contents, any file
 * name) is already stored: then it returns that one instead. Files are
 * named "<fingerprint>-<name>.<ext>", so a repeat is found by fingerprint.
 */
export async function uploadSiteImage(file: File): Promise<UploadResult> {
  const problem = imageFileProblem(file);
  if (problem) throw new Error(problem);

  const base = file.name
    .replace(/\.[^.]*$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'image';
  const ext = (file.name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] ?? file.type.split('/')[1] ?? 'img')
    .toLowerCase();

  const hash = await fingerprint(file);
  if (hash) {
    const { items } = await list({ path: `${SITE_IMAGE_PREFIX}${hash}-` });
    if (items.length > 0) return { url: siteImageUrl(items[0].path), reused: true };
  }

  // No fingerprint (plain http): fall back to a time-based unique name.
  const id = hash ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${SITE_IMAGE_PREFIX}${id}-${base}.${ext}`;

  await uploadData({
    path,
    data: file,
    options: { contentType: file.type },
  }).result;

  return { url: siteImageUrl(path), reused: false };
}
