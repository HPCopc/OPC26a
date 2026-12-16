'use client';
// app/admin/pdfs/page.tsx
// Every PDF uploaded from the dashboard: who can open it and where it is
// used. A PDF still in use can't be deleted, so a delete never leaves a
// broken link on the site.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMessage } from '@/lib/utils';
import { findUsage, loadTextSources, type TextSource } from '@/lib/adminTextSources';
import {
  deleteSitePdf, formatFileSize, listSitePdfs, replaceSitePdf, setSitePdfAccess, uploadSitePdf, type SitePdf,
} from '@/lib/sitePdfs';
import type { PdfAccess } from '@/lib/sitePdfPaths';
import { ACCESS_LABEL, AccessBadge, AccessChoice } from '@/components/admin/PdfPicker';

type Confirm = { id: string; action: 'delete' | 'access' };

export default function AdminPdfsPage() {
  const [pdfs, setPdfs]       = useState<SitePdf[]>([]);
  const [sources, setSources] = useState<TextSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch]   = useState('');
  const [access, setAccess]   = useState<PdfAccess>('members');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy]       = useState<string | null>(null);   // what is happening now
  const uploadInput  = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replacing    = useRef<SitePdf | null>(null);
  const { message, showMessage } = useMessage();

  async function load() {
    setLoading(true);
    try {
      const [all, texts] = await Promise.all([listSitePdfs(), loadTextSources()]);
      setPdfs(all);
      setSources(texts);
      setLoadFailed(false);
    } catch (e) {
      setLoadFailed(true);
      showMessage('❌ ' + (e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  const usage = useMemo(() => new Map(pdfs.map(p => [p.id, findUsage(sources, p.url)])), [pdfs, sources]);

  /** Run one action, then reload the list so it shows what is really stored. */
  async function run(label: string, action: () => Promise<string>) {
    setBusy(label);
    let result: string;
    try {
      result = await action();
    } catch (e) {
      result = '❌ ' + (e as Error).message;
    }
    setBusy(null);
    setConfirm(null);
    await load();
    showMessage(result);
  }

  const upload = (file: File) => run('Uploading…', async () => {
    const pdf = await uploadSitePdf(file, access, p => setBusy(`Uploading… ${p}%`));
    return `✅ Uploaded ${pdf.name}`;
  });

  const replace = (pdf: SitePdf, file: File) => run('Replacing…', async () => {
    await replaceSitePdf(pdf, file, p => setBusy(`Replacing… ${p}%`));
    return '✅ Replaced. Every page using it now opens the new file.';
  });

  const changeAccess = (pdf: SitePdf, to: PdfAccess) => run('Changing…', async () => {
    await setSitePdfAccess(pdf, to);
    return `✅ ${pdf.name} is now ${ACCESS_LABEL[to]}.`;
  });

  const del = (pdf: SitePdf) => run('Deleting…', async () => {
    // Check again: someone may have linked to it since the list loaded.
    const uses = findUsage(await loadTextSources(), pdf.url);
    if (uses.length > 0) return `❌ Not deleted: it is now used in "${uses[0].title}".`;
    await deleteSitePdf(pdf);
    return `✅ Deleted ${pdf.name}`;
  });

  async function copyLink(pdf: SitePdf) {
    try {
      await navigator.clipboard.writeText(pdf.url);
      showMessage('✅ Link copied. Paste it wherever a link is asked for, such as a home page button.');
    } catch {
      showMessage(`Link: ${pdf.url}`);
    }
  }

  const words = search.toLowerCase().split(/[\s-]+/).filter(Boolean);
  const shown = pdfs.filter(p => words.every(w => p.name.toLowerCase().includes(w)));
  const small = 'px-3 py-1.5 text-xs rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40';

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">PDF Files</h1>
          <p className="text-sm text-slate-500 mt-1 max-w-2xl">
            Upload a PDF once and use it on any page. Replacing a PDF updates every page that uses it.
            One still in use can&apos;t be deleted: remove it from those pages first.
          </p>
        </div>
        <button onClick={load} disabled={loading || !!busy}
          className="px-4 py-2 text-sm rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60">
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {(busy || message) && (
        <div role="status" className="mb-4 px-4 py-3 rounded bg-white border border-slate-200 text-sm text-slate-700">
          {busy ?? message}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-5 flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium text-slate-700">Upload new:</span>
        <AccessChoice value={access} onChange={setAccess} disabled={!!busy} />
        <button onClick={() => uploadInput.current?.click()} disabled={!!busy}
          className="px-4 py-1.5 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-60">
          Choose file
        </button>
        <span className="text-xs text-slate-400">PDF up to 25 MB</span>
        <input ref={uploadInput} type="file" accept="application/pdf,.pdf" className="hidden"
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
        <input ref={replaceInput} type="file" accept="application/pdf,.pdf" className="hidden"
          onChange={e => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f && replacing.current) replace(replacing.current, f);
          }} />
      </div>

      <input className="w-full max-w-sm border rounded px-3 py-2 text-sm bg-white mb-4"
        placeholder="Search by name" value={search} onChange={e => setSearch(e.target.value)} />

      {!loading && shown.length === 0 && (
        <p className="text-sm text-slate-400 py-10 text-center">
          {loadFailed ? 'The PDFs could not be loaded. Try Refresh.'
            : pdfs.length === 0 ? 'No PDFs uploaded yet.' : 'No PDFs match.'}
        </p>
      )}

      <ul className="space-y-3 list-none">
        {shown.map(pdf => {
          const uses = usage.get(pdf.id) ?? [];
          const other: PdfAccess = pdf.access === 'public' ? 'members' : 'public';
          const asking = confirm?.id === pdf.id ? confirm.action : null;
          return (
            <li key={pdf.id} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm text-sm space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="font-medium text-slate-800 break-all">📄 {pdf.name}</p>
                <p className="text-xs text-slate-400">
                  <AccessBadge access={pdf.access} />
                  {' · '}{formatFileSize(pdf.size)}
                  {pdf.lastModified && ` · updated ${pdf.lastModified.toLocaleDateString()}`}
                </p>
              </div>

              {uses.length > 0 ? (
                <div className="text-xs">
                  <p className="font-semibold text-emerald-700 mb-1">In use ({uses.length})</p>
                  <ul className="space-y-0.5 list-none">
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
                <p className="text-xs font-semibold text-slate-400">
                  {loading ? 'Checking where it is used…' : 'Not used anywhere'}
                </p>
              )}

              {asking ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-700">
                    {asking === 'delete' ? 'Delete this PDF? This cannot be undone.'
                      : other === 'public' ? 'Let anyone with the link open this PDF?'
                      : 'Ask visitors to sign in before opening this PDF?'}
                  </span>
                  <button disabled={!!busy} onClick={() => (asking === 'delete' ? del(pdf) : changeAccess(pdf, other))}
                    className={`px-3 py-1.5 text-xs rounded text-white disabled:opacity-60 ${asking === 'delete'
                      ? 'bg-red-600 hover:bg-red-700' : 'bg-slate-800 hover:bg-slate-700'}`}>
                    {asking === 'delete' ? 'Yes, delete' : `Yes, make it ${ACCESS_LABEL[other]}`}
                  </button>
                  <button disabled={!!busy} onClick={() => setConfirm(null)} className={small}>Cancel</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <a href={pdf.url} target="_blank" rel="noopener noreferrer" className={small}>Open</a>
                  <button onClick={() => copyLink(pdf)} className={small}>Copy link</button>
                  <button disabled={!!busy} className={small}
                    onClick={() => { replacing.current = pdf; replaceInput.current?.click(); }}>Replace file</button>
                  <button disabled={!!busy} className={small}
                    onClick={() => setConfirm({ id: pdf.id, action: 'access' })}>Make {ACCESS_LABEL[other]}</button>
                  <button
                    disabled={!!busy || loading || uses.length > 0}
                    title={uses.length > 0 ? 'Remove it from the places listed above first' : 'Delete this PDF'}
                    onClick={() => setConfirm({ id: pdf.id, action: 'delete' })}
                    className="px-3 py-1.5 text-xs rounded border border-red-300 text-red-600 bg-white hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed"
                  >Delete</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
