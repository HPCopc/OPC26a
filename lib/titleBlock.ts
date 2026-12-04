/**
 * titleBlock.ts
 * The header band at the top of an article or conference page, sized like
 * the conference banner:
 *
 *   top row     (optional) a sentence or a submenu of links, left/center/right
 *   title block (optional) image left / right / middle / full width + text
 *   bottom row  (optional) like the top row
 *
 * Any part left empty takes no space; if all are empty nothing is shown.
 * Stored as a JSON string in ContentMeta.titleBlock and Page.titleBlock.
 * A record whose titleBlock is empty/missing was saved before this existed
 * and keeps its classic look.
 */

export type Align = 'left' | 'center' | 'right';
export type RowKind = 'none' | 'sentence' | 'menu';
export type Placement = 'left' | 'right' | 'middle' | 'full';
export type Crop = 'top' | 'center' | 'bottom';

export type MenuLink = { label: string; href: string };

export type Row = {
  kind:  RowKind;
  text:  string;          // for "sentence"
  links: MenuLink[];      // for "menu"
  align: Align;
};

export type TitleBlock = {
  top:       Row;
  text:      string;      // title text; first line is the title, further lines smaller (e.g. a date)
  imageUrl:  string;
  placement: Placement;   // middle = image only, no text
  crop:      Crop;        // which part of the image stays in "full"
  bottom:    Row;
};

export const emptyRow = (): Row => ({ kind: 'none', text: '', links: [], align: 'center' });

export const emptyTitleBlock = (): TitleBlock => ({
  top: emptyRow(), text: '', imageUrl: '', placement: 'left', crop: 'center', bottom: emptyRow(),
});

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

function toRow(v: unknown): Row {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    kind:  pick(r.kind, ['none', 'sentence', 'menu'] as const, 'none'),
    text:  typeof r.text === 'string' ? r.text : '',
    links: Array.isArray(r.links)
      ? r.links
          .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
          .map(l => ({ label: String(l.label ?? ''), href: String(l.href ?? '') }))
      : [],
    align: pick(r.align, ['left', 'center', 'right'] as const, 'center'),
  };
}

/** The stored value, or null when the record still uses the classic title. */
export function parseTitleBlock(raw: unknown): TitleBlock | null {
  let v: unknown = raw;
  // Tolerate double-encoded JSON.
  for (let i = 0; i < 3 && typeof v === 'string'; i++) {
    if (!v.trim()) return null;
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!v || typeof v !== 'object') return null;
  const b = v as Record<string, unknown>;
  return {
    top:       toRow(b.top),
    text:      typeof b.text === 'string' ? b.text : '',
    imageUrl:  typeof b.imageUrl === 'string' ? b.imageUrl : '',
    placement: pick(b.placement, ['left', 'right', 'middle', 'full'] as const, 'left'),
    crop:      pick(b.crop, ['top', 'center', 'bottom'] as const, 'center'),
    bottom:    toRow(b.bottom),
  };
}

export function serializeTitleBlock(b: TitleBlock | null): string | null {
  return b ? JSON.stringify(b) : null;
}

/** Links with both a label and an address. */
export const usableLinks = (r: Row) =>
  r.links.filter(l => l.label.trim() && l.href.trim());

export function isRowEmpty(r: Row): boolean {
  if (r.kind === 'sentence') return !r.text.trim();
  if (r.kind === 'menu') return usableLinks(r).length === 0;
  return true;
}

/** The title text as lines: [title, ...smaller lines]. */
export const textLines = (text: string) =>
  text.split('\n').map(l => l.trim()).filter(Boolean);

export function isMainEmpty(b: TitleBlock): boolean {
  return !b.imageUrl.trim() && textLines(b.text).length === 0;
}

export function isTitleBlockEmpty(b: TitleBlock): boolean {
  return isRowEmpty(b.top) && isMainEmpty(b) && isRowEmpty(b.bottom);
}
