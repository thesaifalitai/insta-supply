import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';

import { unregisterPush } from './push';
import { supabase } from './supabase';

export const RoleSchema = z.enum(['customer', 'shop', 'driver']);
export type Role = z.infer<typeof RoleSchema>;

const ProfileSchema = z.object({
  id: z.uuid(),
  role: RoleSchema,
  full_name: z.string(),
});
export type Profile = z.infer<typeof ProfileSchema>;

type AuthState = {
  /** True until the stored session has been read and, if signed in, the profile loaded. */
  loading: boolean;
  session: Session | null;
  /** null when signed in but the account has no role (no access to app data). */
  profile: Profile | null;
  /** Set when the profile could not be loaded, which is not the same as having no role. */
  profileError: Error | null;
  retryProfile: () => void;
};

const AuthContext = createContext<AuthState>({
  loading: true,
  session: null,
  profile: null,
  profileError: null,
  retryProfile: () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionLoaded(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;

  // Everything the app loaded belongs to the person who was signed in. When they sign
  // out, or someone else signs in, it is dropped so the next person never sees it.
  const queryClient = useQueryClient();
  const previousUser = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (previousUser.current && previousUser.current !== userId) queryClient.clear();
    previousUser.current = userId;
  }, [userId, queryClient]);

  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, role, full_name')
        .eq('id', userId!)
        .maybeSingle();
      if (error) throw error;
      return data ? ProfileSchema.parse(data) : null;
    },
  });

  const loading = !sessionLoaded || (Boolean(userId) && profileQuery.isPending);

  return (
    <AuthContext.Provider
      value={{
        loading,
        session,
        profile: profileQuery.data ?? null,
        profileError: profileQuery.error,
        retryProfile: () => void profileQuery.refetch(),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);

export async function signOut() {
  // Stop pushes to this device first; never block sign-out on it.
  await unregisterPush().catch(() => undefined);
  return supabase.auth.signOut();
}
