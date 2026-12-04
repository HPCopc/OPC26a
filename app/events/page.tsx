import { getPage } from '@/lib/getPage';
import { getContentByTopic } from '@/lib/getContent';
import ContentList from '@/components/content/ContentList';
import type { ContentCardItem } from '@/components/content/ContentCard';
import { sanitizeHtml } from '@/lib/sanitizeHtml';

export default async function EventsPage() {
  const page = await getPage('events');
  const { items, nextToken } = await getContentByTopic('events');

  const cardItems: ContentCardItem[] = items.map((item) => ({
    id:        item.id,
    slug:      item.slug,
    title:     item.title,
    topic:     'events' as const,
    date:      item.date,
    excerpt:   item.intro ?? undefined,
    imageUrl:  item.imageUrl ?? undefined,
    imagePosition: item.imagePosition ?? undefined,
    location:  item.location ?? undefined,
    eventDate: item.eventDate ?? undefined,
  }));

  return (
    <main className="max-w-5xl mx-auto px-4 py-10">
      <h1 className="text-3xl font-bold mb-2">
        {page?.title ?? 'Events'}
      </h1>
      {page?.intro && (
        <div
          className="text-gray-500 mb-8"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(page.intro) }}
        />
      )}

      <ContentList
        initialItems={cardItems}
        initialNextToken={nextToken}
        contentType="events"
        requiresAuth={false}
        compact={true}  
        fetchPage={async (token) => {
          'use server';
          const { items: next, nextToken: nextNext } =
            await getContentByTopic('events', token);
          return {
            items: next.map((item) => ({
              id:        item.id,
              slug:      item.slug,
              title:     item.title,
              topic:     'events' as const,
              date:      item.date,
              excerpt:   item.intro ?? undefined,
              imageUrl:  item.imageUrl ?? undefined,
              imagePosition: item.imagePosition ?? undefined,
              location:  item.location ?? undefined,
              eventDate: item.eventDate ?? undefined,
            })),
            nextToken: nextNext,
          };
        }}
        emptyMessage="No upcoming events at this time."
      />
    </main>
  );
}