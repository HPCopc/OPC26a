// One ad: picture, headline, text and button, each optional. The whole card
// is the link. Also used as the preview in /admin/sponsors.
import Link from 'next/link';
import { isImageSrc, safeHref } from '@/lib/links';
import { isSitePdfUrl } from '@/lib/sitePdfPaths';

export type SponsorCardData = {
  id:           string;
  name:         string;
  imageUrl?:    string | null;
  headline?:    string | null;
  text?:        string | null;
  buttonLabel?: string | null;
  href?:        string | null;
  newTab?:      boolean | null;
};

export default function SponsorCard({ item }: { item: SponsorCardData }) {
  const href = safeHref(item.href);
  const hasText = !!(item.headline || item.text || (item.buttonLabel && href));

  const body = (
    <>
      {isImageSrc(item.imageUrl) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl!} alt={item.name} loading="lazy"
          className="w-full aspect-[1200/628] object-contain bg-white" />
      )}
      {hasText && (
        <div className="p-4 flex flex-col items-start gap-2 flex-1">
          {item.headline && <p className="font-bold text-gray-900">{item.headline}</p>}
          {item.text && <p className="text-sm font-normal text-gray-700 whitespace-pre-line">{item.text}</p>}
          {item.buttonLabel && href && (
            <span className="mt-auto inline-block px-4 py-2 rounded bg-amber-600 text-white text-sm font-semibold">
              {item.buttonLabel}
            </span>
          )}
        </div>
      )}
    </>
  );

  const className = 'h-full flex flex-col bg-white rounded-lg border border-gray-200 shadow-sm overflow-hidden wrap-anywhere';
  if (!href) return <div className={className}>{body}</div>;

  const linkClass = `${className} hover:no-underline hover:shadow-md`;
  const openNew = !!item.newTab || isSitePdfUrl(href);
  if (href.startsWith('/') && !openNew) {
    return <Link href={href} className={linkClass}>{body}</Link>;
  }
  return (
    <a href={href} className={linkClass}
      rel="sponsored noopener noreferrer" target={openNew ? '_blank' : undefined}>
      {body}
    </a>
  );
}
