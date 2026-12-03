// One page per conference menu item. Text comes from the admin-editable Page
// record "conference-<section>" (Admin → Pages → conference → <section>).
// Until that record is published, the starter text below is shown.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPage } from '@/lib/getPage';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { CONFERENCE_SECTIONS } from '@/lib/taxonomy';

const STARTER_TEXT: Record<string, string> = {
  about:
    '<p>The Opportunity Crudes Conference has brought together refiners, crude traders, technology providers, policymakers and technical experts since 2008. The 10th conference takes place April 5–6, 2027 in Houston, TX (US).</p>' +
    '<p>This year’s theme is “Leveraging AI and ML to Navigate Crude Market Uncertainty: Optimizing Crude Procurement, Quality Management, and Refinery Operations.”</p>',
  agenda:       '<p>The conference agenda will be posted here.</p>',
  abstracts:    '<p>Information on submitting abstracts will be posted here.</p>',
  speakers:     '<p>Speakers will be announced here.</p>',
  qa:           '<p>Answers to common questions about the conference will be posted here.</p>',
  registration: '<p>Registration details will be available here soon.</p>',
  sponsorships: '<p>Sponsorship opportunities will be posted here.</p>',
  venue:        '<p>Houston, TX (US). Venue details will be announced here.</p>',
  testimonials: '<p>Comments from attendees of past Opportunity Crudes Conferences will be posted here.</p>',
};

type Props = { params: Promise<{ section: string }> };

const findSection = (slug: string) => CONFERENCE_SECTIONS.find((s) => s.slug === slug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  const item = findSection(section);
  return { title: `${item?.label ?? 'Conference'} | Opportunity Crudes Conference 2027` };
}

export default async function ConferenceSectionPage({ params }: Props) {
  const { section } = await params;
  const item = findSection(section);
  if (!item) notFound();

  const page = await getPage(`conference-${section}`);
  const html = page?.intro ?? STARTER_TEXT[section] ?? '';

  return (
    <article>
      <h1 className="text-3xl font-bold text-gray-900 mb-6">{page?.title ?? item.label}</h1>
      <div
        className="text-gray-700 leading-relaxed space-y-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:text-lg [&_h3]:font-semibold [&_a]:text-blue-700 [&_a]:underline"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
      />
    </article>
  );
}
