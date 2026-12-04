'use client';
// Admin editor for a title block (lib/titleBlock.ts): top row, image + title
// text, bottom row, with a live preview of the band. Used by the Content
// Manager (articles) and Page Manager (conference pages and banner).

import ImageUploadField from './ImageUploadField';
import TitleBand from '@/components/TitleBand';
import {
  type TitleBlock, type Row, type Align, type Placement, type Crop,
  isTitleBlockEmpty,
} from '@/lib/titleBlock';

function Segmented<T extends string>({ value, options, onChange }: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded border border-slate-300 overflow-hidden">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`px-3 py-1.5 text-sm ${value === o.value
            ? 'bg-slate-800 text-white'
            : 'bg-white text-slate-700 hover:bg-slate-50'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const ALIGN_OPTIONS: { value: Align; label: string }[] = [
  { value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' },
];

function RowEditor({ title, row, onChange }: { title: string; row: Row; onChange: (r: Row) => void }) {
  const setLink = (i: number, patch: Partial<Row['links'][number]>) =>
    onChange({ ...row, links: row.links.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const move = (i: number, d: -1 | 1) => {
    const links = [...row.links];
    const j = i + d;
    if (j < 0 || j >= links.length) return;
    [links[i], links[j]] = [links[j], links[i]];
    onChange({ ...row, links });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-medium text-slate-700 w-24">{title}</span>
        <Segmented
          value={row.kind}
          options={[
            { value: 'none', label: 'None' },
            { value: 'sentence', label: 'Sentence' },
            { value: 'menu', label: 'Submenu' },
          ]}
          onChange={kind => onChange({
            ...row,
            kind,
            links: kind === 'menu' && row.links.length === 0 ? [{ label: '', href: '' }] : row.links,
          })}
        />
        {row.kind !== 'none' && (
          <Segmented value={row.align} options={ALIGN_OPTIONS} onChange={align => onChange({ ...row, align })} />
        )}
      </div>

      {row.kind === 'sentence' && (
        <input
          className="w-full border rounded px-3 py-2 text-sm"
          placeholder="One short sentence"
          value={row.text}
          onChange={e => onChange({ ...row, text: e.target.value })}
        />
      )}

      {row.kind === 'menu' && (
        <div className="space-y-2">
          {row.links.map((l, i) => (
            <div key={i} className="flex gap-2 items-center">
              <input
                className="w-40 border rounded px-2 py-1.5 text-sm"
                placeholder="Label, e.g. Register"
                value={l.label}
                onChange={e => setLink(i, { label: e.target.value })}
              />
              <input
                className="flex-1 min-w-0 border rounded px-2 py-1.5 text-sm font-mono"
                placeholder="/register or https://…"
                value={l.href}
                onChange={e => setLink(i, { href: e.target.value })}
              />
              <button type="button" title="Move up" onClick={() => move(i, -1)}
                className="px-2 py-1 text-xs border rounded bg-white hover:bg-slate-50">↑</button>
              <button type="button" title="Move down" onClick={() => move(i, 1)}
                className="px-2 py-1 text-xs border rounded bg-white hover:bg-slate-50">↓</button>
              <button type="button" title="Remove"
                onClick={() => onChange({ ...row, links: row.links.filter((_, j) => j !== i) })}
                className="px-2 py-1 text-xs border border-red-200 text-red-600 rounded bg-white hover:bg-red-50">✕</button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => onChange({ ...row, links: [...row.links, { label: '', href: '' }] })}
            className="px-3 py-1.5 text-xs border rounded bg-white hover:bg-slate-50"
          >
            + Add link
          </button>
        </div>
      )}
    </div>
  );
}

export default function TitleBlockEditor({ value, onChange, pageTitle }: {
  value: TitleBlock;
  onChange: (b: TitleBlock) => void;
  pageTitle?: string;   // for "Copy from Title"
}) {
  const set = (patch: Partial<TitleBlock>) => onChange({ ...value, ...patch });
  const hasImage = !!value.imageUrl.trim();

  return (
    <div className="space-y-5">
      <RowEditor title="Top row" row={value.top} onChange={top => set({ top })} />

      <div className="border-t pt-4 space-y-3">
        <p className="text-sm font-medium text-slate-700">Title block</p>

        <ImageUploadField
          value={value.imageUrl}
          onChange={imageUrl => set({ imageUrl })}
          position="center"
          onPositionChange={() => {}}
          showPosition={false}
        />

        {hasImage && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-600 w-24">Image</span>
            <Segmented<Placement>
              value={value.placement}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'right', label: 'Right' },
                { value: 'middle', label: 'Middle' },
                { value: 'full', label: 'Full width' },
              ]}
              onChange={placement => set({ placement })}
            />
            {value.placement === 'full' && (
              <>
                <span className="text-sm text-slate-600">Keep</span>
                <Segmented<Crop>
                  value={value.crop}
                  options={[
                    { value: 'top', label: 'Top' },
                    { value: 'center', label: 'Center' },
                    { value: 'bottom', label: 'Bottom' },
                  ]}
                  onChange={crop => set({ crop })}
                />
              </>
            )}
          </div>
        )}

        {hasImage && value.placement === 'middle' ? (
          <p className="text-xs text-slate-500">Middle shows the image only, without title text.</p>
        ) : (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm text-slate-600">Title text</label>
              {pageTitle !== undefined && (
                <button
                  type="button"
                  onClick={() => set({ text: pageTitle })}
                  className="text-xs text-blue-700 hover:underline"
                >
                  Copy from Title
                </button>
              )}
            </div>
            <textarea
              className="w-full border rounded px-3 py-2 text-sm"
              rows={3}
              placeholder={'First line: the title (large, up to 2 lines)\nMore lines: smaller text, e.g. a date'}
              value={value.text}
              onChange={e => set({ text: e.target.value })}
            />
          </div>
        )}
      </div>

      <div className="border-t pt-4">
        <RowEditor title="Bottom row" row={value.bottom} onChange={bottom => set({ bottom })} />
      </div>

      <div className="border-t pt-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-slate-400 mb-2">Preview</p>
        {isTitleBlockEmpty(value) ? (
          <p className="text-sm text-slate-400">Nothing filled in, so nothing is shown and no space is used.</p>
        ) : (
          <div className="border rounded overflow-hidden bg-white">
            <TitleBand block={value} />
          </div>
        )}
      </div>
    </div>
  );
}
