import HomeBoxCard from '@/components/HomeBoxCard';
import ScrollToBoxAnchor from '@/components/ScrollToBoxAnchor';
import { getHomeBoxes } from '@/lib/getHomeBoxes';
import { cookies } from 'next/headers';
import { fetchAuthSession } from 'aws-amplify/auth/server';
import { runWithAmplifyServerContext } from '@/utils/amplifyServerUtils';

// Boxes are admin-managed (/admin/home), so always render fresh.
export const dynamic = 'force-dynamic';

// Only decides whether to show Register buttons, so a failed check just
// counts as signed out.
async function isSignedIn(): Promise<boolean> {
  try {
    return await runWithAmplifyServerContext({
      nextServerContext: { cookies },
      operation: async (contextSpec) => !!(await fetchAuthSession(contextSpec)).tokens,
    });
  } catch {
    return false;
  }
}

export default async function HomePage() {
  const [boxes, signedIn] = await Promise.all([getHomeBoxes(), isSignedIn()]);   // boxes sorted by sortOrder
  // One row per sort order: boxes with the same order sit side by side, so
  // each row's tops line up as on the original site.
  const rows = [...new Set(boxes.map((b) => b.sortOrder))].sort((a, b) => a - b).map((order) => ({
    order,
    left:  boxes.filter((b) => b.sortOrder === order && b.column === 'left'),
    right: boxes.filter((b) => b.sortOrder === order && b.column === 'right'),
  }));

  if (boxes.length === 0) {
    return <div className="max-w-6xl mx-auto px-4 py-10" />;
  }

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8">
      <ScrollToBoxAnchor />
      {/* Phones: one column, rows in order (left box before right box). */}
      <div className="flex flex-col gap-6 md:hidden">
        {[...boxes]
          .sort((a, b) => a.sortOrder - b.sortOrder || (a.column === 'left' ? -1 : 1))
          .map((box) => <HomeBoxCard key={box.id} box={box} signedIn={signedIn} />)}
      </div>

      {/* Wider screens: two columns in rows; the boxes in a row share its height. */}
      <div className="hidden md:grid md:grid-cols-2 gap-6">
        {rows.map((row) => [row.left, row.right].map((cell, i) => (
          <div key={`${row.order}-${i}`} className="flex flex-col gap-6 [&>section]:flex-1">
            {cell.map((box) => <HomeBoxCard key={box.id} box={box} signedIn={signedIn} />)}
          </div>
        )))}
      </div>
    </div>
  );
}
