import type { Session } from '@supabase/supabase-js';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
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
};

const AuthContext = createContext<AuthState>({ loading: true, session: null, profile: null });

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
    <AuthContext.Provider value={{ loading, session, profile: profileQuery.data ?? null }}>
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
