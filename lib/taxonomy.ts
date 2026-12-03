// lib/taxonomy.ts
// Single source of truth for site taxonomy.
// Used by: admin forms (dropdowns) and frontend SubNav components.

export interface TaxonomyItem {
  label: string;
  slug:  string;
}

export interface TopicTaxonomy {
  subcat1: TaxonomyItem[];
  subcat2: Record<string, TaxonomyItem[]>;
}

// news → markets subtopics.
const MARKETS_SUBTOPICS: TaxonomyItem[] = [
  { label: 'Feature of the Week',        slug: 'feature-of-the-week'      },
  { label: 'Futures Weekly Recaps',       slug: 'futures-weekly-recaps'    },
  { label: 'Forecasts',                   slug: 'forecasts'                },
  { label: 'Crude Trades',                slug: 'crude-trades'             },
  { label: 'Oil Production Newsflash',    slug: 'oil-production-newsflash' },
  { label: 'OSP Differentials',           slug: 'osp-differentials'        },
  { label: 'Climate Scrutiny',            slug: 'climate-scrutiny'         },
];

// news and top10 share one category tree, so the two can't drift apart.
const NEWS_TAXONOMY: TopicTaxonomy = {
    subcat1: [
      { label: 'Markets',               slug: 'markets'    },
      { label: 'Opportunity Crudes',    slug: 'opc'        },
      { label: 'Shale Oil',             slug: 'shaleoil'   },
      { label: 'Crude Quality & Mgmt',  slug: 'crudeqm'    },
      { label: 'Crude Processing',      slug: 'crudep'     },
      { label: 'Technology',            slug: 'technology' },
    ],
    subcat2: {
      markets: MARKETS_SUBTOPICS,
      opc: [
        { label: 'General', slug: 'general' },
      ],
      shaleoil: [
        { label: 'General', slug: 'general' },
      ],
      crudeqm: [
        { label: 'Crude Contaminants',          slug: 'crude-contaminants'       },
        { label: 'Assays of Major Crudes',      slug: 'assays-of-major-crudes'   },
        { label: 'Low Carbon-Intensity Crudes', slug: 'low-carbon-intensity'     },
      ],
      crudep: [
        { label: 'Refinery Throughputs',        slug: 'refinery-throughputs'     },
        { label: 'Crude Procurements',          slug: 'crude-procurements'       },
        { label: 'Biocrudes, Pyrolysis Oil',    slug: 'biocrudes-pyrolysis'      },
      ],
      technology: [
        { label: 'Licenses',                    slug: 'licenses'                 },
      ],
    },
};

export const TAXONOMY: Record<string, TopicTaxonomy> = {

  news:  NEWS_TAXONOMY,
  top10: NEWS_TAXONOMY,

  videos: {
    subcat1: [
      { label: 'Presentations', slug: 'presentations' },
      { label: 'Seminars',      slug: 'seminars'      },
    ],
    subcat2: {},
  },

  whitepapers: { subcat1: [], subcat2: {} },
  resources:   { subcat1: [], subcat2: {} },
  events:      { subcat1: [], subcat2: {} },

};

// Topics that only have admin-editable Page records (no Content items), so
// they appear in the admin Pages screen but not in the Contents/Home pickers.
export const CONFERENCE_SECTIONS: TaxonomyItem[] = [
  { label: 'About',        slug: 'about'        },
  { label: 'Agenda',       slug: 'agenda'       },
  { label: 'Abstracts',    slug: 'abstracts'    },
  { label: 'Speakers',     slug: 'speakers'     },
  { label: 'Q&A',          slug: 'qa'           },
  { label: 'Registration', slug: 'registration' },
  { label: 'Sponsorships', slug: 'sponsorships' },
  { label: 'Venue',        slug: 'venue'        },
  { label: 'Testimonials', slug: 'testimonials' },
];

const PAGE_ONLY_TAXONOMY: Record<string, TopicTaxonomy> = {
  conference: { subcat1: CONFERENCE_SECTIONS, subcat2: {} },
};

const taxonomyFor = (topic: string): TopicTaxonomy | undefined =>
  TAXONOMY[topic] ?? PAGE_ONLY_TAXONOMY[topic];

// ── Helpers ───────────────────────────────────────────────────────────────────

/** All top-level topics */
export const TOPICS = Object.keys(TAXONOMY) as string[];

/** Topics offered in the admin Pages screen (content topics + page-only ones) */
export const PAGE_TOPICS = [...TOPICS, ...Object.keys(PAGE_ONLY_TAXONOMY)];

/** ContentMeta.topicSubcat1 — index key scoping a subcat1 to its topic */
export function topicSubcat1Key(topic: string, subcat1: string): string {
  return `${topic}#${subcat1}`;
}

/** ContentMeta.topicSubcat2 — index key scoping a subcat2 to its topic + subcat1 */
export function topicSubcat2Key(topic: string, subcat1: string, subcat2: string): string {
  return `${topic}#${subcat1}#${subcat2}`;
}

/** Get subcat1 items for a topic */
export function getSubcat1(topic: string): TaxonomyItem[] {
  return taxonomyFor(topic)?.subcat1 ?? [];
}

/** Get subcat2 items for a topic + subcat1 */
export function getSubcat2(topic: string, subcat1: string): TaxonomyItem[] {
  return taxonomyFor(topic)?.subcat2[subcat1] ?? [];
}

/** Check if a topic+subcat1 has subcat2 */
export function hasSubcat2(topic: string, subcat1: string): boolean {
  return (taxonomyFor(topic)?.subcat2[subcat1]?.length ?? 0) > 0;
}

/** Build a Page slug from parts */
export function buildPageSlug(
  topic: string,
  subcat1?: string,
  subcat2?: string
): string {
  if (subcat2) return `${topic}-${subcat1}-${subcat2}`;
  if (subcat1) return `${topic}-${subcat1}`;
  return topic;
}
