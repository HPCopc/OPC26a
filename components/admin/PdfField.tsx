'use client';
// The optional PDF of a white paper or resource. The value is the PDF's
// address (/api/pdf/<id>); the page shows a Download button when it's set.

import { useEffect, useState } from 'react';
import PdfPicker, { AccessBadge } from './PdfPicker';
import { listSitePdfs, type SitePdf } from '@/lib/sitePdfs';
import { isSitePdfUrl } from '@/lib/sitePdfPaths';

export default function PdfField({ value, onChange, isPublicTopic }: {
  value: string;
  onChange: (url: string) => void;
  isPublicTopic: boolean;   // the page itself is open to everyone
}) {
  const [picking, setPicking] = useState(false);
  const [pdf, setPdf]         = useState<SitePdf | null>(null);
  const [missing, setMissing] = useState<string | null>(null);   // address that no longer exists

  // Look up the name and access of a PDF saved earlier.
  const known = pdf?.url === value;
  useEffect(() => {
    if (!isSitePdfUrl(value) || known) return;
    let current = true;
    listSitePdfs().then(all => {
      if (!current) return;
      const found = all.find(p => p.url === value) ?? null;
      if (found) setPdf(found);
      else setMissing(value);
    }).catch(() => {});
    return () => { current = false; };
  }, [value, known]);

  const shown = known ? pdf : null;
  const button = 'px-3 py-2 text-sm rounded border border-slate-300 bg-white hover:bg-slate-50 whitespace-nowrap';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {value && (isSitePdfUrl(value) ? (
          <a href={value} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-700 break-all mr-2">
            📄 {shown?.name ?? 'PDF'}
          </a>
        ) : (
          <span className="text-sm font-mono text-slate-500 break-all mr-2">{value}</span>
        ))}
        {shown && <AccessBadge access={shown.access} />}
        <button type="button" onClick={() => setPicking(true)} className={button}>
          {value ? 'Choose a different PDF' : 'Add PDF'}
        </button>
        {value && (
          <button type="button" onClick={() => onChange('')} className={button}>Remove</button>
        )}
      </div>

      {!value && (
        <p className="text-xs text-slate-500">No PDF added. Visitors will not see a Download button.</p>
      )}
      {value && !isSitePdfUrl(value) && (
        <p className="text-xs text-red-600">
          This is an old file location that doesn&apos;t work, so no Download button is shown. Add the PDF again.
        </p>
      )}
      {value && missing === value && !shown && (
        <p className="text-xs text-red-600">This PDF no longer exists. Add another one or remove it.</p>
      )}
      {shown && isPublicTopic && shown.access === 'members' && (
        <p className="text-xs text-amber-700">
          This page is open to everyone, but visitors must sign in to open this PDF. You can make it Public in PDF Files.
        </p>
      )}
      {shown && !isPublicTopic && shown.access === 'public' && (
        <p className="text-xs text-amber-700">
          This page is for members only, but anyone with the link can open this PDF. You can change that in PDF Files.
        </p>
      )}

      {picking && (
        <PdfPicker
          onClose={() => setPicking(false)}
          onPick={p => { setPdf(p); setPicking(false); onChange(p.url); }}
        />
      )}
    </div>
  );
}
