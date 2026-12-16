'use client';
// Pop-up for adding a PDF: upload a new one, or choose one already
// uploaded. Used by the rich text editor and the white paper / resource form.

import { useEffect, useRef, useState } from 'react';
import { formatFileSize, listSitePdfs, uploadSitePdf, type SitePdf } from '@/lib/sitePdfs';
import type { PdfAccess } from '@/lib/sitePdfPaths';

export const ACCESS_LABEL: Record<PdfAccess, string> = { members: 'Members only', public: 'Public' };

export function AccessBadge({ access }: { access: PdfAccess }) {
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${access === 'public' ? 'text-green-700' : 'text-amber-700'}`}>
      {ACCESS_LABEL[access]}
    </span>
  );
}

/** Who can open a PDF about to be uploaded. */
export function AccessChoice({ value, onChange, disabled }: {
  value: PdfAccess; onChange: (a: PdfAccess) => void; disabled?: boolean;
}) {
  return (
    <div className="inline-flex rounded border border-slate-300 overflow-hidden" role="group" aria-label="Who can open it">
      {(['members', 'public'] as const).map(a => (
        <button
          key={a}
          type="button"
          disabled={disabled}
          aria-pressed={value === a}
          onClick={() => onChange(a)}
          className={`px-3 py-1.5 text-sm disabled:opacity-60 ${value === a
            ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
        >
          {ACCESS_LABEL[a]}
        </button>
      ))}
    </div>
  );
}

export default function PdfPicker({ onPick, onClose }: {
  onPick: (pdf: SitePdf) => void;
  onClose: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [pdfs, setPdfs]         = useState<SitePdf[] | null>(null);
  const [search, setSearch]     = useState('');
  const [access, setAccess]     = useState<PdfAccess>('members');
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError]       = useState<string | null>(null);
  const uploading = progress !== null;

  useEffect(() => {
    listSitePdfs().then(setPdfs).catch(e => {
      setPdfs([]);
      setError((e as Error).message);
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !uploading) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [uploading, onClose]);

  async function upload(file: File) {
    setError(null);
    setProgress(0);
    try {
      onPick(await uploadSitePdf(file, access, setProgress));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PDF could not be uploaded.');
      setProgress(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  const words = search.toLowerCase().split(/[\s-]+/).filter(Boolean);
  const shown = (pdfs ?? []).filter(p => words.every(w => p.name.toLowerCase().includes(w)));

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Add a PDF">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[85vh] flex flex-col text-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <p className="font-semibold text-slate-800 text-base">Add a PDF</p>
          <button type="button" onClick={onClose} disabled={uploading}
            className="text-slate-500 hover:text-slate-800 disabled:opacity-40">Cancel</button>
        </div>

        <div className="p-5 border-b space-y-3">
          <p className="font-medium text-slate-700">Upload new</p>
          <div className="flex flex-wrap items-center gap-3">
            <AccessChoice value={access} onChange={setAccess} disabled={uploading} />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
              className="px-4 py-1.5 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 disabled:opacity-60"
            >
              {uploading ? `Uploading… ${progress}%` : 'Choose file'}
            </button>
          </div>
          <p className="text-xs text-slate-400">
            PDF up to 25 MB. {access === 'members'
              ? 'Visitors will be asked to sign in before opening it.'
              : 'Anyone with the link can open it.'}
          </p>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }}
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>

        <div className="p-5 flex-1 min-h-0 flex flex-col gap-3">
          <p className="font-medium text-slate-700">Or choose existing</p>
          <input
            className="w-full border rounded px-3 py-2"
            placeholder="Search by name"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <ul className="overflow-y-auto min-h-0 divide-y border rounded list-none">
            {shown.map(p => (
              <li key={p.id}>
                <button type="button" disabled={uploading} onClick={() => onPick(p)}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-3 disabled:opacity-60">
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-800 break-all">{p.name}</span>
                    <span className="text-xs text-slate-400">
                      {formatFileSize(p.size)}{p.lastModified && ` · ${p.lastModified.toLocaleDateString()}`}
                    </span>
                  </span>
                  <AccessBadge access={p.access} />
                </button>
              </li>
            ))}
            {shown.length === 0 && (
              <li className="px-3 py-6 text-center text-slate-400">
                {pdfs === null ? 'Loading…' : pdfs.length === 0 ? 'No PDFs uploaded yet.' : 'No PDFs match.'}
              </li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
