// components/TitleBand.tsx
// Renders a TitleBlock (lib/titleBlock.ts) as a full-width gray band, the
// same size and style as the conference banner. Place it directly under
// the site header (outside any narrow page container). Empty parts take
// no space; an all-empty block renders nothing.

import Link from 'next/link';
import { safeHref, isExternalHref, isImageSrc } from '@/lib/sanitizeHtml';
import { isSitePdfUrl } from '@/lib/sitePdfPaths';
import {
  type TitleBlock, type Row, type Align,
  isRowEmpty, isMainEmpty, isTitleBlockEmpty, textLines, usableLinks,
} from '@/lib/titleBlock';

const JUSTIFY: Record<Align, string> = { left: 'justify-start', center: 'justify-center', right: 'justify-end' };
const TEXT:    Record<Align, string> = { left: 'text-left',     center: 'text-center',    right: 'text-right'  };
const CROP = { top: 'object-top', center: 'object-center', bottom: 'object-bottom' } as const;

function BandRow({ row, label }: { row: Row; label: string }) {
  if (isRowEmpty(row)) return null;

  if (row.kind === 'sentence') {
    return (
      <div className="max-w-6xl mx-auto px-4 py-2">
        <p className={`text-sm md:text-base text-gray-700 ${TEXT[row.align]}`}>{row.text.trim()}</p>
      </div>
    );
  }

  return (
    <nav aria-label={label} className="max-w-6xl mx-auto px-4">
      <ul className={`flex gap-1 overflow-x-auto whitespace-nowrap list-none ${JUSTIFY[row.align]}`}>
        {usableLinks(row).map((l, i) => {
          const href = safeHref(l.href);
          if (!href) return null;
          const cls = 'block px-3 py-2 text-sm font-medium text-gray-700 hover:text-blue-700 hover:no-underline';
          return (
            <li key={i}>
              {isExternalHref(href) || isSitePdfUrl(href)
                ? <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{l.label}</a>
                : <Link href={href} className={cls}>{l.label}</Link>}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

type Heading = 'h1' | 'h2';

function TitleText({ text, light = false, as: H = 'h1' }: { text: string; light?: boolean; as?: Heading }) {
  const [title, ...rest] = textLines(text);
  if (!title) return null;
  return (
    <div className="min-w-0">
      <H className={`text-2xl md:text-3xl font-bold line-clamp-2 ${light ? 'text-white drop-shadow' : 'text-gray-900'}`}>
        {title}
      </H>
      {rest.map((line, i) => (
        <p key={i} className={`text-sm md:text-base mt-1 truncate ${light ? 'text-white/90' : 'text-gray-700'}`}>
          {line}
        </p>
      ))}
    </div>
  );
}

function MainBlock({ block, heading }: { block: TitleBlock; heading: Heading }) {
  if (isMainEmpty(block)) return null;
  const img = isImageSrc(block.imageUrl) ? block.imageUrl : '';
  const hasText = textLines(block.text).length > 0;

  // Full width: the image fills the band (cropped as chosen), text on top.
  if (img && block.placement === 'full') {
    return (
      <div className="relative h-[88px] md:h-[112px] overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} alt="" className={`absolute inset-0 w-full h-full object-cover ${CROP[block.crop]}`} />
        {hasText && <div className="absolute inset-0 bg-black/45" />}
        <div className="relative max-w-6xl mx-auto px-4 h-full flex items-center">
          <TitleText text={block.text} light as={heading} />
        </div>
      </div>
    );
  }

  // Middle: the image alone, centered.
  if (img && block.placement === 'middle') {
    return (
      <div className="max-w-6xl mx-auto px-4 py-4 flex justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img} alt="" className="h-14 md:h-20 w-auto max-w-full object-contain" />
      </div>
    );
  }

  // Left / right (or no image): like the conference banner.
  return (
    <div className={`max-w-6xl mx-auto px-4 py-4 flex items-start gap-4 ${
      img && block.placement === 'right' ? 'flex-row-reverse justify-between' : ''}`}>
      {img && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt="" className="h-14 md:h-20 w-auto max-w-[160px] md:max-w-[240px] object-contain shrink-0" />
      )}
      <TitleText text={block.text} as={heading} />
    </div>
  );
}

/** heading: use "h2" when the page has its own h1 (e.g. the conference banner). */
export default function TitleBand({ block, heading = 'h1' }: { block: TitleBlock; heading?: Heading }) {
  if (isTitleBlockEmpty(block)) return null;
  return (
    <div className="bg-slate-50 border-b border-gray-200">
      <BandRow row={block.top} label="Page links" />
      <MainBlock block={block} heading={heading} />
      <BandRow row={block.bottom} label="Section links" />
    </div>
  );
}
