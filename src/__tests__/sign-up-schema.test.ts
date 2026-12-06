import { validateSignUp } from '@/features/auth/sign-up-schema';

describe('validateSignUp', () => {
  const ok = { fullName: 'Ada', email: 'a@b.test', password: 'secret1' };
  it('accepts a name, email and password', () => {
    expect(validateSignUp(ok)).toBeNull();
  });
  it('rejects a blank name', () => {
    expect(validateSignUp({ ...ok, fullName: '   ' })).toMatch(/name/i);
  });
  it('still checks email and password', () => {
    expect(validateSignUp({ ...ok, email: 'nope' })).toMatch(/email/i);
    expect(validateSignUp({ ...ok, password: '1' })).toMatch(/password/i);
  });
});
