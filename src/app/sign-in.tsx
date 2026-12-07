import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Banner, Button, Card, Field, Lockup, typography } from '@/components/ui';
import { validateSignIn } from '@/features/auth/sign-in-schema';
import { supabase } from '@/lib/supabase';
import { fontSize, sizes, spacing } from '@/theme';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();
  // No header on this screen, so the content keeps clear of the status and navigation bars itself.
  const safeArea = {
    paddingTop: insets.top + spacing[6],
    paddingBottom: insets.bottom + spacing[6],
  };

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
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.flex}
    >
      <ScrollView
        contentContainerStyle={[styles.container, safeArea]}
        keyboardShouldPersistTaps="handled"
      >
        <Lockup />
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
        <View style={styles.linkWrap}>
          <Link href="/sign-up" style={[typography.link, styles.link]}>
            New here? Create an account
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, justifyContent: 'center', padding: spacing[6], gap: spacing[4] },
  form: { gap: spacing[3], padding: spacing[5] },
  linkWrap: { minHeight: sizes.control, justifyContent: 'center', alignItems: 'center' },
  link: { fontSize: fontSize.md, textAlign: 'center', paddingVertical: spacing[3] },
});
