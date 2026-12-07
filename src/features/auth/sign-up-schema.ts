import { z } from 'zod';

import { SignInSchema } from './sign-in-schema';

/** Sign-up adds a name; the role is never sent: the database makes every sign-up a customer. */
export const SignUpSchema = SignInSchema.extend({
  fullName: z.string().trim().min(1, 'Enter your name.').max(80, 'Name is too long.'),
});

export type SignUpInput = z.infer<typeof SignUpSchema>;

/** Returns the first validation message, or null when the input is valid. */
export function validateSignUp(input: SignUpInput): string | null {
  const result = SignUpSchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid input.');
}
