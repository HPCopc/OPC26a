// Compact conference banner shown above the conference menu on every
// /conference page. Admins can override it with the "conference" Page record:
// its title replaces the heading and its intro (rich text) replaces the
// date/location/theme lines.
import { getPage } from '@/lib/getPage';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { parseTitleBlock } from '@/lib/titleBlock';
import TitleBand from '@/components/TitleBand';

const DEFAULT_TITLE = '10th Opportunity Crudes Conference';

export default async function ConferenceBanner() {
  const page = await getPage('conference');

  // Once the banner page has a title block, it is shown instead of this
  // fixed design (and may be left empty to hide the banner).
  const titleBlock = parseTitleBlock(page?.titleBlock);
  if (titleBlock) return <TitleBand block={titleBlock} heading="h2" />;

  return (
    <div className="bg-slate-50 border-b border-gray-200">
      <div className="max-w-6xl mx-auto px-4 py-4 flex items-start gap-4">
        <img src="/drop1.png" alt="" className="w-14 h-14 md:w-20 md:h-20 shrink-0" />
        <div className="min-w-0">
          <h2 className="text-2xl md:text-3xl font-bold text-gray-900">
            {page?.title ?? DEFAULT_TITLE}
          </h2>
          {page?.intro ? (
            <div
              className="text-sm md:text-base text-gray-700 mt-1"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(page.intro) }}
            />
          ) : (
            <>
              <p className="text-sm md:text-base font-semibold text-blue-700 mt-1">
                April 5–6, 2027 · Houston, TX (US)
              </p>
              <p className="text-xs md:text-sm italic text-gray-600 mt-1">
                Leveraging AI and ML to Navigate Crude Market Uncertainty:
                <br />
                Optimizing Crude Procurement, Quality Management, and Refinery Operations
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
