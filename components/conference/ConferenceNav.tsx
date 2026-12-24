'use client';

// Horizontal conference menu. Scrolls sideways on narrow screens, and stays
// on screen under the slim header bar (Header.tsx, 3.5rem tall).
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ConferenceMenuItem } from '@/lib/conference';

export default function ConferenceNav({ items }: { items: ConferenceMenuItem[] }) {
  const pathname = usePathname();
  const listRef  = useRef<HTMLUListElement>(null);

  // On narrow screens, slide the current page's link into view. Moves only
  // the menu itself (scrollIntoView could also move the page).
  useEffect(() => {
    const list = listRef.current;
    const link = list?.querySelector('[aria-current="page"]');
    if (!list || !link) return;
    const l = list.getBoundingClientRect();
    const a = link.getBoundingClientRect();
    list.scrollLeft += a.left - l.left - (l.width - a.width) / 2;
  }, [pathname, items]);

  return (
    <nav aria-label="Conference" className="sticky top-14 z-30 border-b border-gray-200 bg-white">
      <ul ref={listRef} className="max-w-6xl mx-auto px-4 flex gap-1 overflow-x-auto list-none whitespace-nowrap">
        {items.map((s) => {
          const href   = `/conference/${s.slug}`;
          const active = pathname === href;
          return (
            <li key={s.slug}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`block px-3 py-3 text-sm font-medium border-b-2 hover:no-underline ${
                  active
                    ? 'border-blue-700 text-blue-700'
                    : 'border-transparent text-gray-700 hover:text-blue-700'
                }`}
              >
                {s.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
