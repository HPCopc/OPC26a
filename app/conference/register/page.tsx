// Old address: the registration form now lives on the conference menu's
// Registration page (/conference/registration). Forward, keeping ?event=.
import { redirect } from 'next/navigation';

type Props = { searchParams: Promise<{ event?: string }> };

export default async function ConferenceRegisterRedirect({ searchParams }: Props) {
  const event = (await searchParams).event?.replace(/[^a-z0-9]/g, '');
  redirect(`/conference/registration${event ? `?event=${event}` : ''}`);
}
