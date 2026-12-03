import ConferenceBanner from '@/components/conference/ConferenceBanner';
import ConferenceNav from '@/components/conference/ConferenceNav';

export default function ConferenceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ConferenceBanner />
      <ConferenceNav />
      <div className="max-w-6xl mx-auto px-4 py-8">{children}</div>
    </>
  );
}
