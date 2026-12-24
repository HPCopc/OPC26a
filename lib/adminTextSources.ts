'use client';
/**
 * adminTextSources.ts
 * Every piece of site content that can mention an uploaded image or PDF, as
 * plain text to search. The Images and PDF Files managers use it to show
 * where a file is used and to stop one in use from being deleted, so a new
 * field that can hold a link or picture must be added here.
 */

import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';

const client = generateClient<Schema>({ authMode: 'userPool' });

export type Usage = { kind: string; title: string; href: string };
export type TextSource = Usage & { text: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function listAll<T>(fetchPage: (nextToken?: string | null) => Promise<any>): Promise<T[]> {
  const all: T[] = [];
  let nextToken: string | null | undefined;
  do {
    const { data, errors, nextToken: next } = await fetchPage(nextToken);
    if (errors?.length) throw new Error(errors[0].message);
    all.push(...data);
    nextToken = next;
  } while (nextToken);
  return all;
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ');

export async function loadTextSources(): Promise<TextSource[]> {
  const [metas, publicBodies, protectedBodies, pages, boxes, ads] = await Promise.all([
    listAll<Schema['ContentMeta']['type']>(t => client.models.ContentMeta.list({ limit: 1000, nextToken: t })),
    listAll<Schema['PublicContentBody']['type']>(t => client.models.PublicContentBody.list({ limit: 1000, nextToken: t })),
    listAll<Schema['ProtectedContentBody']['type']>(t => client.models.ProtectedContentBody.list({ limit: 1000, nextToken: t })),
    listAll<Schema['Page']['type']>(t => client.models.Page.list({ limit: 1000, nextToken: t })),
    listAll<Schema['HomeBox']['type']>(t => client.models.HomeBox.list({ limit: 1000, nextToken: t })),
    listAll<Schema['SiteAd']['type']>(t => client.models.SiteAd.list({ limit: 1000, nextToken: t })),
  ]);

  const titleByMeta = new Map(metas.map(m => [m.id, m.title]));
  return [
    ...metas.map(m => ({
      kind: `Content (${m.topic})`, title: m.title, href: '/admin/contents',
      text: join(m.imageUrl, m.intro, m.titleBlock),
    })),
    ...[...publicBodies, ...protectedBodies].map(b => ({
      kind: 'Content body', title: titleByMeta.get(b.metaId) ?? '(deleted article)', href: '/admin/contents',
      text: join(b.body, b.fileKey),
    })),
    ...pages.map(p => ({
      kind: 'Page', title: `${p.title} (/${p.slug})`, href: '/admin/pages',
      text: join(p.intro, p.content, p.titleBlock),
    })),
    ...boxes.map(h => ({
      kind: 'Home page box', title: h.title, href: '/admin/home',
      text: join(h.description, h.titleLink, h.moreLink, ...(h.buttons ?? []).map(b => b?.href)),
    })),
    ...ads.map(ad => ({
      kind: 'Ad', title: ad.name, href: '/admin/sponsors',
      text: join(ad.imageUrl, ad.href),
    })),
  ];
}

/** The places that mention `needle` (a file's path or address). */
export function findUsage(sources: TextSource[], needle: string): Usage[] {
  return sources
    .filter(s => s.text.includes(needle))
    .map(({ kind, title, href }) => ({ kind, title, href }));
}
