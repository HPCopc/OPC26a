// /conference/register: the registration form for the open conference event.
// (Static segment: takes precedence over /conference/[section].)
import type { Metadata } from 'next';
import RegistrationForm from '@/components/conference/RegistrationForm';

export const metadata: Metadata = { title: 'Register | Opportunity Crudes Conference' };

type Props = { searchParams: Promise<{ event?: string }> };

export default async function ConferenceRegisterPage({ searchParams }: Props) {
  const { event } = await searchParams;
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold text-gray-900 mb-6">Conference registration</h1>
      <RegistrationForm eventId={event?.replace(/[^a-z0-9]/g, '') || undefined} />
    </div>
  );
}
