'use client';
// An article's main picture in the admin form: upload one from the computer,
// or paste an https:// link. Shows a preview and lets the admin remove it.

import { useRef, useState } from 'react';
import { uploadSiteImage } from '@/lib/siteImages';
import { isImageSrc } from '@/lib/sanitizeHtml';
import { IMAGE_POSITIONS, imagePositionClass } from '@/lib/imagePosition';

export default function ImageUploadField({ value, onChange, position, onPositionChange, showPosition = true }: {
  value: string;
  onChange: (url: string) => void;
  position: string;
  onPositionChange: (pos: string) => void;
  showPosition?: boolean;   // only matters for the Image above / below layouts
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote]   = useState<string | null>(null);

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    setNote(null);
    try {
      const { url, reused } = await uploadSiteImage(file);
      onChange(url);
      if (reused) setNote('This picture was already uploaded, so the existing one is used.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The image could not be uploaded.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          className="flex-1 min-w-0 border rounded px-3 py-2 text-sm"
          placeholder="Upload an image, or paste https://..."
          value={value}
          onChange={e => onChange(e.target.value)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInput.current?.click()}
          className="px-3 py-2 text-sm rounded border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
        >
          {uploading ? 'Uploading…' : 'Upload image'}
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="px-3 py-2 text-sm rounded border border-slate-300 bg-white hover:bg-slate-50"
          >
            Remove
          </button>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          className="hidden"
          onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }}
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {note && <p className="text-xs text-emerald-700">{note}</p>}
      {value && isImageSrc(value) && (
        <div className="flex items-start gap-4">
          {/* Same 16:9 frame the site uses, so the admin sees how it will look. */}
          <div className="w-64 aspect-[16/9] bg-slate-100 rounded border overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt="" className={`w-full h-full object-contain ${imagePositionClass(position)}`} />
          </div>
          {showPosition && <div>
            <p className="text-xs font-medium text-slate-600 mb-1">Position</p>
            <div className="inline-flex rounded border border-slate-300 overflow-hidden">
              {IMAGE_POSITIONS.map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onPositionChange(p)}
                  className={`px-3 py-1.5 text-sm capitalize ${
                    (position || 'center') === p ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>}
        </div>
      )}
    </div>
  );
}
