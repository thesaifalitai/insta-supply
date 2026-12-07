import { validateSignIn } from '@/features/auth/sign-in-schema';

describe('validateSignIn', () => {
  it('accepts a valid email and password', () => {
    expect(validateSignIn({ email: 'a@b.test', password: 'secret1' })).toBeNull();
  });
  it('rejects a bad email', () => {
    expect(validateSignIn({ email: 'nope', password: 'secret1' })).toMatch(/email/i);
  });
  it('rejects a short password', () => {
    expect(validateSignIn({ email: 'a@b.test', password: '123' })).toMatch(/password/i);
  });
});
