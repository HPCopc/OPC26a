import ConferenceBanner from '@/components/conference/ConferenceBanner';
import ConferenceNav from '@/components/conference/ConferenceNav';
import { getConferenceMenu } from '@/lib/getConferenceMenu';

// Each page sets its own width, so a page's title band can span the screen.
export default async function ConferenceLayout({ children }: { children: React.ReactNode }) {
  const { items } = await getConferenceMenu();
  return (
    <>
      <ConferenceBanner />
      <ConferenceNav items={items} />
      {children}
    </>
  );
}
