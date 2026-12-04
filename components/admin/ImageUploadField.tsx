'use client';
// An article's main picture in the admin form: upload one from the computer,
// or paste an https:// link. Shows a preview and lets the admin remove it.

import { useRef, useState } from 'react';
import { uploadSiteImage } from '@/lib/siteImages';
import { isImageSrc } from '@/lib/sanitizeHtml';

export default function ImageUploadField({ value, onChange }: {
  value: string;
  onChange: (url: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setUploading(true);
    setError(null);
    try {
      onChange(await uploadSiteImage(file));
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
      {value && isImageSrc(value) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={value} alt="" className="h-32 rounded border object-cover" />
      )}
    </div>
  );
}
