'use client';
/**
 * siteImages.ts
 * Uploads an image from the admin dashboard to the site-images/ folder
 * and returns the address pages should use for it.
 */

import { uploadData } from 'aws-amplify/storage';
import { SITE_IMAGE_PREFIX, siteImageUrl } from './siteImagePaths';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Why the file can't be uploaded, or null if it's fine. */
export function imageFileProblem(file: File): string | null {
  if (!ALLOWED_TYPES.includes(file.type)) return 'Please choose a JPG, PNG, GIF or WebP image.';
  if (file.size > MAX_IMAGE_BYTES) return 'That image is over 10 MB. Please use a smaller one.';
  return null;
}

/** Uploads the file and returns its /api/image/... address. */
export async function uploadSiteImage(file: File): Promise<string> {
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
  const rand = Math.random().toString(36).slice(2, 8);
  const path = `${SITE_IMAGE_PREFIX}${Date.now()}-${rand}-${base}.${ext}`;

  await uploadData({
    path,
    data: file,
    options: { contentType: file.type },
  }).result;

  return siteImageUrl(path);
}
