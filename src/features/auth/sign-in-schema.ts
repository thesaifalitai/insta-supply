import { z } from 'zod';

export const SignInSchema = z.object({
  email: z.email('Enter a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

export type SignInInput = z.infer<typeof SignInSchema>;

/** Returns the first validation message, or null when the input is valid. */
export function validateSignIn(input: SignInInput): string | null {
  const result = SignInSchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid input.');
}
