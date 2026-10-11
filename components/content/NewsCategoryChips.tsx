import Link from 'next/link';
import { getSubcat1 } from '@/lib/taxonomy';

const CHIP     = 'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150';
const ACTIVE   = 'bg-amber-600 text-white';
const INACTIVE = 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50';

type Props = {
  /** 'all', 'top10', or a news subcat1 slug such as 'markets'. */
  active:     string;
  className?: string;
};

/** The All · Top 10s · <categories> row shared by the News and Top 10 listing pages. */
export default function NewsCategoryChips({ active, className = 'mb-8' }: Props) {
  const chips = [
    { label: 'All',     href: '/news',  key: 'all'   },
    { label: 'Top 10s', href: '/top10', key: 'top10' },
    ...getSubcat1('news').map((s) => ({ label: s.label, href: `/news/${s.slug}`, key: s.slug })),
  ];

  return (
    <div className={`flex gap-2 flex-wrap ${className}`}>
      {chips.map((c) => (
        <Link key={c.key} href={c.href} className={`${CHIP} ${c.key === active ? ACTIVE : INACTIVE}`}>
          {c.label}
        </Link>
      ))}
    </div>
  );
}
