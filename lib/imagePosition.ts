/**
 * imagePosition.ts
 * Where an article's main picture sits inside its 16:9 frame when its
 * shape differs (e.g. a square image): left, center (default) or right.
 */

export const IMAGE_POSITIONS = ['center', 'left', 'right'] as const;
export type ImagePosition = (typeof IMAGE_POSITIONS)[number];

export function toImagePosition(v: string | null | undefined): ImagePosition {
  return v === 'left' || v === 'right' ? v : 'center';
}

/** Tailwind object-position class for the image. */
export function imagePositionClass(v: string | null | undefined): string {
  const pos = toImagePosition(v);
  return pos === 'left' ? 'object-left' : pos === 'right' ? 'object-right' : 'object-center';
}
