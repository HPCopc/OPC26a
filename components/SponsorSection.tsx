'use client';
// Ads between the page and the footer, managed at /admin/sponsors. Three per
// row on computers, two on tablets, one on phones; a short last row is
// centered. Shows nothing when no ad is running.
//
// Loaded in the browser so the pages themselves can stay static. Files, CSS
// and addresses say "sponsor", not "ad", because ad blockers match on names.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '@/amplify/data/resource';
import SponsorCard, { type SponsorCardData } from '@/components/SponsorCard';

const client = generateClient<Schema>();

// Admin, sign-in pages and forms people should finish undistracted.
const HIDDEN_ON = ['/admin', '/login', '/register', '/onboarding', '/profile/edit', '/conference/registration', '/conference/sponsorships'];

export default function SponsorSection() {
  const pathname = usePathname();
  const hidden = HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const [items, setItems] = useState<SponsorCardData[] | null>(null);

  useEffect(() => {
    if (hidden || items) return;
    let cancelled = false;
    // Ads are an extra: whatever goes wrong here must not break the page.
    (async () => {
      try {
        const { data, errors } = await client.queries.publishedSiteAds({ authMode: 'apiKey' });
        if (errors?.length) throw new Error(errors[0].message);
        if (cancelled || !data) return;
        setItems(
          data
            .filter((ad): ad is NonNullable<typeof ad> => ad != null)
            .sort((x, y) => (x.sortOrder ?? 0) - (y.sortOrder ?? 0)),
        );
      } catch (err) {
        console.error('[SponsorSection] Failed:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [hidden, items]);

  if (hidden || !items?.length) return null;

  return (
    <section aria-label="Sponsored" className="w-full max-w-6xl mx-auto px-4 mt-12 print:hidden">
      <div className="border-t border-gray-200 pt-4 mb-4 flex items-baseline justify-between text-xs text-gray-500">
        <h2 className="uppercase tracking-wide">Sponsored</h2>
        <Link href="/contact" className="font-normal">Advertise with us</Link>
      </div>
      <div className="flex flex-wrap justify-center gap-6">
        {items.map((item) => (
          <div key={item.id} className="w-full sm:w-[calc((100%-1.5rem)/2)] lg:w-[calc((100%-3rem)/3)]">
            <SponsorCard item={item} />
          </div>
        ))}
      </div>
    </section>
  );
}
