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
import RegistrationForm from '@/components/conference/RegistrationForm';
import SponsorshipForm from '@/components/conference/SponsorshipForm';

type Props = {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ event?: string }>;
};

/** The menu pages that also show a form below their text. */
const REGISTRATION = 'registration';
const SPONSORSHIPS = 'sponsorships';

async function load(section: string) {
  const [page, menu] = await Promise.all([getPage(`conference-${section}`), getConferenceMenu()]);
  const menuItem = menu.items.find(i => i.slug === section);
  // After setup only real pages exist; before it, the fixed sections too.
  // The registration page always exists, because it carries the form.
  if (!page && (menu.setUp || !menuItem) && section !== REGISTRATION) return null;
  return { page, label: menuItem?.label ?? page?.title ?? section };
}

/** The page's own text: Page content, or the Intro while content is empty. */
const hasContent = (html: string | null | undefined) =>
  !!html && html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim() !== '' || /<img/i.test(html ?? '');

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  const found = await load(section);
  const page = found?.page;
  // With separate content, the Intro is the summary for search results.
  const summary = page && hasContent(page.content) && page.intro
    ? page.intro.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)
    : undefined;
  return {
    title: `${page?.title ?? found?.label ?? 'Conference'} | Opportunity Crudes Conference 2027`,
    ...(summary ? { description: summary } : {}),
  };
}

export default async function ConferenceSectionPage({ params, searchParams }: Props) {
  const { section } = await params;
  const found = await load(section);
  if (!found) notFound();

  const { page, label } = found;
  const isRegistration = section === REGISTRATION;
  const isSponsorships = section === SPONSORSHIPS;
  const hasForm = isRegistration || isSponsorships;
  let html = hasContent(page?.content)
    ? page!.content!
    : page?.intro ?? STARTER_TEXT[section] ?? '';
  // The "details available soon" placeholder makes no sense above a form.
  if (hasForm && html.trim() === STARTER_TEXT[section]) html = '';
  const eventId = hasForm
    ? (await searchParams).event?.replace(/[^a-z0-9]/g, '') || undefined
    : undefined;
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
          {hasForm && (
            <div className={`max-w-3xl ${hasContent(html) ? 'mt-8' : ''}`}>
              {isRegistration ? <RegistrationForm eventId={eventId} /> : <SponsorshipForm eventId={eventId} />}
            </div>
          )}
        </article>
      </div>
    </>
  );
}
