/**
 * conference.ts
 * The conference menu and its starter pages.
 *
 * Until an admin clicks "Set up conference menu" in Page Manager, the menu
 * is the fixed CONFERENCE_SECTIONS list and missing pages show STARTER_TEXT
 * (how the site has always worked). Setting up gives every conference page
 * a menu order; from then on the menu is built only from the Page records
 * "conference-<page>": admins add, rename, reorder, hide and delete items.
 */

import { CONFERENCE_SECTIONS } from './taxonomy';

export const CONFERENCE_PREFIX = 'conference-';

export type ConferenceMenuItem = { slug: string; label: string };

export const STARTER_TEXT: Record<string, string> = {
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

/** "conference-venue" → "venue" */
export const conferenceSection = (pageSlug: string) => pageSlug.slice(CONFERENCE_PREFIX.length);

type MenuPage = {
  slug: string;
  title: string;
  menuLabel: string | null;
  menuOrder: number | null;
  showInMenu: boolean | null;
};

/** True once the admin has set up the menu (any conference page has an order). */
export const isMenuSetUp = (pages: MenuPage[]) => pages.some(p => p.menuOrder != null);

/** Menu items from the published conference pages, or the fixed list before setup. */
export function buildConferenceMenu(pages: MenuPage[]): ConferenceMenuItem[] {
  if (!isMenuSetUp(pages)) {
    return CONFERENCE_SECTIONS.map(s => ({ slug: s.slug, label: s.label }));
  }
  return pages
    .filter(p => p.slug.startsWith(CONFERENCE_PREFIX) && p.showInMenu !== false)
    .sort((a, b) =>
      (a.menuOrder ?? 9999) - (b.menuOrder ?? 9999) || a.title.localeCompare(b.title))
    .map(p => ({ slug: conferenceSection(p.slug), label: p.menuLabel?.trim() || p.title }));
}
