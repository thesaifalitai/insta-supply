import { Redirect } from 'expo-router';

import { useAuth } from '@/lib/auth';

/** Entry route: sends each user to the home screen for their role. */
export default function Index() {
  const { session, profile } = useAuth();
  if (!session) return <Redirect href="/sign-in" />;
  if (!profile) return <Redirect href="/no-access" />;
  return <Redirect href={`/${profile.role}`} />;
}
