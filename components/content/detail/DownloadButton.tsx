// Download button of a white paper or resource; nothing when it has no PDF.
import { isSitePdfUrl } from '@/lib/sitePdfPaths';

export default function DownloadButton({ href, label }: { href: string | null; label: string }) {
  if (!isSitePdfUrl(href)) return null;
  return (
    <div className="mb-8">
      <a href={href} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00a86b] text-white text-sm font-semibold rounded-lg hover:bg-[#008f5a] transition-colors">
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
        {label}
      </a>
    </div>
  );
}
