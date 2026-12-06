import { z } from 'zod';

/**
 * Public, build-time configuration. Only the Supabase URL and the publishable
 * (anon) key belong here: both are safe to ship in the app. Secret keys (Supabase
 * service role, Stripe secret) live only in Supabase secrets on the server.
 */
const EnvSchema = z.object({
  EXPO_PUBLIC_SUPABASE_URL: z.url(),
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
});

export const env = EnvSchema.parse({
  EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});
