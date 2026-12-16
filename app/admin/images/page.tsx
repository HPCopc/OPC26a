'use client';
// app/admin/images/page.tsx
// Every image uploaded from the dashboard (the site-images/ folder), with
// where each one is used. Images still in use can't be deleted, so a
// delete never leaves a broken picture on the site.

import { useEffect, useMemo, useState } from 'react';
import { list, remove } from 'aws-amplify/storage';
import { findUsage, loadTextSources, type TextSource } from '@/lib/adminTextSources';
import { formatFileSize } from '@/lib/sitePdfs';
import { useMessage } from '@/lib/utils';
import { SITE_IMAGE_PREFIX, siteImageUrl } from '@/lib/siteImagePaths';

type StoredImage = { path: string; size?: number; lastModified?: Date };
/**
 * The name the file had when uploaded:
 * "<32-hex fingerprint>-chart.png" or "1733300000000-ab12cd-chart.png" → "chart.png"
 */
function displayName(path: string) {
  const file = path.slice(SITE_IMAGE_PREFIX.length);
  return file.replace(/^[0-9a-f]{32}-/, '').replace(/^\d+-[a-z0-9]+-/, '');
}

export default function AdminImagesPage() {
  const [images, setImages]   = useState<StoredImage[]>([]);
  const [sources, setSources] = useState<TextSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter]   = useState<'all' | 'unused' | 'used'>('all');
  const [confirmPath, setConfirmPath] = useState<string | null>(null);
  const [busyPath, setBusyPath]       = useState<string | null>(null);
  const { message, showMessage } = useMessage();

  async function load() {
    setLoading(true);
    try {
      const [stored, texts] = await Promise.all([
        list({ path: SITE_IMAGE_PREFIX, options: { listAll: true } }),
        loadTextSources(),
      ]);
      const items = stored.items
        .filter(i => i.path !== SITE_IMAGE_PREFIX)
        .map(i => ({ path: i.path, size: i.size, lastModified: i.lastModified }))
        .sort((a, b) => (b.lastModified?.getTime() ?? 0) - (a.lastModified?.getTime() ?? 0));
      setImages(items);
      setSources(texts);
    } catch (e) {
      showMessage('❌ ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const usage = useMemo(() => {
    const map = new Map<string, ReturnType<typeof findUsage>>();
    for (const img of images) {
      map.set(img.path, findUsage(sources, img.path));
    }
    return map;
  }, [images, sources]);

  const shown = images.filter(img => {
    const n = usage.get(img.path)?.length ?? 0;
    return filter === 'all' || (filter === 'unused' ? n === 0 : n > 0);
  });
  const unusedCount = images.filter(img => (usage.get(img.path)?.length ?? 0) === 0).length;

  async function handleDelete(path: string) {
    setBusyPath(path);
    try {
      await remove({ path });
      setImages(prev => prev.filter(i => i.path !== path));
      showMessage(`✅ Deleted ${displayName(path)}`);
    } catch (e) {
      showMessage('❌ ' + (e as Error).message);
    } finally {
      setBusyPath(null);
      setConfirmPath(null);
    }
  }

  async function copyLink(path: string) {
    try {
      await navigator.clipboard.writeText(siteImageUrl(path));
      showMessage('✅ Link copied. Paste it into an Image field to reuse this picture.');
    } catch {
      showMessage(`Link: ${siteImageUrl(path)}`);
    }
  }

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Images</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            Every image uploaded from the dashboard. An image still used on a page, article or
            home page box can&apos;t be deleted: remove it there first, then delete it here.
          </p>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="px-4 py-2 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60"
        >
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {message && (
        <div className="mb-4 px-4 py-3 rounded bg-white border border-slate-200 text-sm text-slate-700">{message}</div>
      )}

      <div className="flex items-center gap-2 mb-5 text-sm">
        {(['all', 'unused', 'used'] as const).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full border ${filter === f
              ? 'bg-slate-800 text-white border-slate-800'
              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}`}
          >
            {f === 'all' ? `All (${images.length})`
              : f === 'unused' ? `Not used (${unusedCount})`
              : `In use (${images.length - unusedCount})`}
          </button>
        ))}
      </div>

      {!loading && shown.length === 0 && (
        <p className="text-sm text-slate-400 py-10 text-center">
          {images.length === 0 ? 'No images uploaded yet.' : 'No images match this filter.'}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map(img => {
          const uses = usage.get(img.path) ?? [];
          const confirming = confirmPath === img.path;
          return (
            <div key={img.path} className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm flex flex-col">
              <a href={siteImageUrl(img.path)} target="_blank" rel="noopener noreferrer"
                 className="block aspect-[16/9] bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={siteImageUrl(img.path)} alt="" loading="lazy" className="w-full h-full object-contain" />
              </a>
              <div className="p-4 flex-1 flex flex-col gap-2 text-sm">
                <p className="font-medium text-slate-800 break-all">{displayName(img.path)}</p>
                <p className="text-xs text-slate-400">
                  {formatFileSize(img.size)}
                  {img.lastModified && ` · uploaded ${img.lastModified.toLocaleDateString()}`}
                </p>

                {uses.length > 0 ? (
                  <div className="text-xs">
                    <p className="font-semibold text-emerald-700 mb-1">In use ({uses.length})</p>
                    <ul className="space-y-0.5">
                      {uses.map((u, i) => (
                        <li key={i}>
                          <a href={u.href} className="text-slate-600 hover:underline">
                            <span className="text-slate-400">{u.kind}:</span> {u.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-slate-400">Not used anywhere</p>
                )}

                <div className="mt-auto pt-2 flex gap-2">
                  <button
                    onClick={() => copyLink(img.path)}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 bg-white hover:bg-slate-50"
                  >
                    Copy link
                  </button>
                  {confirming ? (
                    <>
                      <button
                        onClick={() => handleDelete(img.path)}
                        disabled={busyPath === img.path}
                        className="px-3 py-1.5 text-xs rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {busyPath === img.path ? 'Deleting…' : 'Yes, delete'}
                      </button>
                      <button
                        onClick={() => setConfirmPath(null)}
                        className="px-3 py-1.5 text-xs rounded border border-slate-300 bg-white hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setConfirmPath(img.path)}
                      disabled={uses.length > 0}
                      title={uses.length > 0 ? 'Remove it from the places listed above first' : 'Delete this image'}
                      className="px-3 py-1.5 text-xs rounded border border-red-300 text-red-600 bg-white hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
