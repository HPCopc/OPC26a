import { redirect } from 'next/navigation';

// Top 10 has no category pages; /top10 lists all current articles.
export default function Top10Subcat1Page() {
  redirect('/top10');
}
