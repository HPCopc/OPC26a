/**
 * titleLayout.ts
 * How an article's title and main picture are arranged at the top of its
 * page. Cards in listings always show the picture in a 16:9 frame.
 */

export const TITLE_LAYOUTS = [
  { value: 'image-above', label: 'Image above',      hint: 'Picture across the top, title underneath' },
  { value: 'image-below', label: 'Image below',      hint: 'Title first, picture underneath' },
  { value: 'image-left',  label: 'Image left',       hint: 'Picture on the left, title beside it' },
  { value: 'image-right', label: 'Image right',      hint: 'Title on the left, picture on the right' },
  { value: 'title-over',  label: 'Title over image', hint: 'Title in the middle of the picture (may crop the edges)' },
  { value: 'title-only',  label: 'Title only',       hint: 'No picture at the top; still used on the card' },
] as const;

export type TitleLayout = (typeof TITLE_LAYOUTS)[number]['value'];

/** Articles saved before this setting existed look as they did: image above. */
export function toTitleLayout(v: string | null | undefined): TitleLayout {
  return TITLE_LAYOUTS.some(l => l.value === v) ? (v as TitleLayout) : 'image-above';
}
