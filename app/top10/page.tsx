import { getPage } from '@/lib/getPage';
import { getLatestContent } from '@/lib/getContent';
import { TOP10_BOX_SIZE } from '@/lib/getHomeBoxes';
import ContentList from '@/components/content/ContentList';
import type { ContentCardItem } from '@/components/content/ContentCard';
import NewsCategoryChips from '@/components/content/NewsCategoryChips';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

// Lists only the current Top 10 articles (the same ones as the home page's
// Weekly Insights box), since older ones can't be opened. Hence no paging.
export default async function Top10Page() {
  const page  = await getPage('top10');
  const items = await getLatestContent('top10', null, null, TOP10_BOX_SIZE);

  const cardItems: ContentCardItem[] = items.map((item) => ({
    id:       item.id,
    slug:     item.slug,
    title:    item.title,
    topic:    'top10' as const,
    date:     item.date,
    excerpt:  item.intro ?? undefined,
    imageUrl: item.imageUrl ?? undefined,
    imagePosition: item.imagePosition ?? undefined,
    subcat1:  item.subcat1 ?? undefined,
    subcat2:  item.subcat2 ?? undefined,
  }));

  return (
    <main className="max-w-5xl mx-auto px-4 py-10">
      <h1 className="text-3xl font-bold mb-2">
        {page?.title ?? 'Top 10'}
      </h1>
      {page?.intro && (
        <div
          className="text-gray-500 mb-8"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(page.intro) }}
        />
      )}

      <NewsCategoryChips active="top10" />

      <ContentList
        initialItems={cardItems}
        initialNextToken={null}
        contentType="top10"
        emptyMessage="No Top 10 articles available at this time."
      />
    </main>
  );
}
