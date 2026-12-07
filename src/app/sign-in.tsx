import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';

import { Banner, Button, Card, Field, Text } from '@/components/ui';
import { validateSignIn } from '@/features/auth/sign-in-schema';
import { supabase } from '@/lib/supabase';
import { colors, fonts, fontSize, spacing } from '@/theme';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit() {
    const input = { email: email.trim(), password };
    const invalid = validateSignIn(input);
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    const { error: authError } = await supabase.auth.signInWithPassword(input);
    setBusy(false);
    // Navigation happens automatically: the root layout reacts to the new session.
    if (authError) setError(authError.message);
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <Text style={styles.brand}>InstaSupply</Text>
      <Card style={styles.form}>
        <Field
          accessibilityLabel="Email"
          autoCapitalize="none"
          autoComplete="email"
          inputMode="email"
          placeholder="Email"
          value={email}
          onChangeText={setEmail}
        />
        <Field
          accessibilityLabel="Password"
          autoComplete="password"
          placeholder="Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={onSubmit}
        />
        {error ? <Banner tone="error">{error}</Banner> : null}
        <Button label="Sign in" busy={busy} onPress={onSubmit} />
      </Card>
      <Link href="/sign-up" style={styles.link}>
        New here? Create an account
      </Link>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing[6], gap: spacing[4] },
  brand: {
    fontSize: fontSize['3xl'],
    fontWeight: '800',
    color: colors.primary.main,
    textAlign: 'center',
  },
  form: { gap: spacing[3], padding: spacing[5] },
  link: {
    color: colors.primary.main,
    fontFamily: fonts.semibold,
    fontSize: fontSize.md,
    textAlign: 'center',
  },
});
