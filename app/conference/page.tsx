import { redirect } from 'next/navigation';
import { getConferenceMenu } from '@/lib/getConferenceMenu';

// /conference opens the first page in the conference menu.
export default async function ConferencePage() {
  const { items } = await getConferenceMenu();
  redirect(`/conference/${items[0]?.slug ?? 'about'}`);
}
