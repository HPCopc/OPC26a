// components/content/detail/ArticleHeader.tsx
// Title (plus optional date line) and main picture at the top of an
// article, arranged by its Title layout (lib/titleLayout.ts). The picture
// area is about 30% of the screen height (180–360 px) and shows the whole
// image, except "Title over image", which fills the area. On phones the
// side-by-side layouts stack: picture first, title below.

import { imagePositionClass } from '@/lib/imagePosition';
import { toTitleLayout } from '@/lib/titleLayout';

type Props = {
  title:          string;
  imageUrl?:      string | null;
  imagePosition?: string | null;
  titleLayout?:   string | null;
  subtitle?:      string;            // e.g. the formatted date
};

const AREA_H = 'h-[clamp(180px,30vh,360px)]';

export default function ArticleHeader({ title, imageUrl, imagePosition, titleLayout, subtitle }: Props) {
  const layout = imageUrl ? toTitleLayout(titleLayout) : 'title-only';

  const heading = (light = false) => (
    <>
      <h1 className={`text-3xl font-bold ${light ? 'text-white drop-shadow' : 'text-gray-900'} ${subtitle ? 'mb-2' : ''}`}>
        {title}
      </h1>
      {subtitle && (
        <p className={`text-sm ${light ? 'text-white/85' : 'text-gray-500'}`}>{subtitle}</p>
      )}
    </>
  );

  if (layout === 'title-only') {
    return <header className="mb-6">{heading()}</header>;
  }

  if (layout === 'title-over') {
    return (
      <header className={`relative mb-8 ${AREA_H} rounded-lg overflow-hidden bg-slate-800`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl!} alt="" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-black/45" />
        <div className="relative h-full flex flex-col items-center justify-center text-center px-6">
          {heading(true)}
        </div>
      </header>
    );
  }

  if (layout === 'image-left' || layout === 'image-right') {
    return (
      <header className={`mb-8 flex flex-col gap-4 md:items-center md:gap-8 ${layout === 'image-right' ? 'md:flex-row-reverse' : 'md:flex-row'}`}>
        <div className={`${AREA_H} w-full md:w-auto md:max-w-[60%] shrink-0 bg-slate-100 rounded-lg overflow-hidden`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl!} alt={title} className="h-full w-full md:w-auto object-contain" />
        </div>
        <div className="flex-1 min-w-0">{heading()}</div>
      </header>
    );
  }

  const picture = (
    <div className={`${AREA_H} bg-slate-100 rounded-lg overflow-hidden`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl!} alt={title} className={`w-full h-full object-contain ${imagePositionClass(imagePosition)}`} />
    </div>
  );

  return layout === 'image-below' ? (
    <header className="mb-8">
      <div className="mb-6">{heading()}</div>
      {picture}
    </header>
  ) : (
    <header className="mb-8">
      <div className="mb-6">{picture}</div>
      {heading()}
    </header>
  );
}
