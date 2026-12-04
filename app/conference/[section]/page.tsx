// One page per conference menu item: the Page record "conference-<section>"
// (Admin → Page Manager). Before the menu is set up, the fixed sections show
// starter text until their record is published (see lib/conference.ts).
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPage } from '@/lib/getPage';
import { getConferenceMenu } from '@/lib/getConferenceMenu';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { STARTER_TEXT } from '@/lib/conference';
import { parseTitleBlock } from '@/lib/titleBlock';
import TitleBand from '@/components/TitleBand';

type Props = { params: Promise<{ section: string }> };

async function load(section: string) {
  const [page, menu] = await Promise.all([getPage(`conference-${section}`), getConferenceMenu()]);
  const menuItem = menu.items.find(i => i.slug === section);
  // After setup only real pages exist; before it, the fixed sections too.
  if (!page && (menu.setUp || !menuItem)) return null;
  return { page, label: menuItem?.label ?? page?.title ?? section };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  const found = await load(section);
  return { title: `${found?.page?.title ?? found?.label ?? 'Conference'} | Opportunity Crudes Conference 2027` };
}

export default async function ConferenceSectionPage({ params }: Props) {
  const { section } = await params;
  const found = await load(section);
  if (!found) notFound();

  const { page, label } = found;
  const html = page?.intro ?? STARTER_TEXT[section] ?? '';
  const titleBlock = parseTitleBlock(page?.titleBlock);

  return (
    <>
      {titleBlock && <TitleBand block={titleBlock} />}
      <div className="max-w-6xl mx-auto px-4 py-8">
        <article>
          {!titleBlock && (
            <h1 className="text-3xl font-bold text-gray-900 mb-6">{page?.title ?? label}</h1>
          )}
          <div
            className="text-gray-700 leading-relaxed space-y-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:text-lg [&_h3]:font-semibold [&_a]:text-blue-700 [&_a]:underline"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
          />
        </article>
      </div>
    </>
  );
}
