import { Link } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Banner,
  Button,
  Card,
  Field,
  Lockup,
  PasswordField,
  Text,
  typography,
} from '@/components/ui';
import { validateSignUp } from '@/features/auth/sign-up-schema';
import { supabase } from '@/lib/supabase';
import { fontSize, sizes, spacing } from '@/theme';

/** Customer sign-up. Shops and drivers are created by the platform operator. */
export default function SignUp() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();
  // No header on this screen, so the content keeps clear of the status and navigation bars itself.
  const safeArea = {
    paddingTop: insets.top + spacing[6],
    paddingBottom: insets.bottom + spacing[6],
  };

  async function onSubmit() {
    const input = { fullName: fullName.trim(), email: email.trim(), password };
    const invalid = validateSignUp(input);
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    const { data, error: authError } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      // user_metadata only; the role comes from the database, never from the app.
      options: { data: { full_name: input.fullName } },
    });
    setBusy(false);
    if (authError) return setError(authError.message);
    // With email confirmation on there is no session yet; otherwise the root
    // layout sees the new session and navigates on its own.
    if (!data.session) setCheckEmail(true);
  }

  if (checkEmail) {
    return (
      <View style={[styles.container, safeArea]}>
        <Card style={styles.form}>
          <Text style={[typography.title, styles.center]}>Check your email</Text>
          <Text style={[typography.body, typography.muted, styles.center]}>
            We sent a confirmation link to {email.trim()}. Open it, then sign in.
          </Text>
        </Card>
        <View style={styles.linkWrap}>
          <Link href="/sign-in" style={[typography.link, styles.link]}>
            Back to sign in
          </Link>
        </View>
      </View>
    );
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
            accessibilityLabel="Name"
            autoComplete="name"
            placeholder="Name"
            value={fullName}
            onChangeText={setFullName}
          />
          <Field
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            inputMode="email"
            placeholder="Email"
            value={email}
            onChangeText={setEmail}
          />
          <PasswordField
            accessibilityLabel="Password"
            autoComplete="new-password"
            placeholder="Password (6+ characters)"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={onSubmit}
          />
          {error ? <Banner tone="error">{error}</Banner> : null}
          <Button label="Sign up" busy={busy} onPress={onSubmit} />
        </Card>
        <View style={styles.linkWrap}>
          <Link href="/sign-in" style={[typography.link, styles.link]}>
            Already have an account? Sign in
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flexGrow: 1, justifyContent: 'center', padding: spacing[6], gap: spacing[4] },
  center: { textAlign: 'center' },
  form: { gap: spacing[3], padding: spacing[5] },
  linkWrap: { minHeight: sizes.control, justifyContent: 'center', alignItems: 'center' },
  link: { fontSize: fontSize.md, textAlign: 'center', paddingVertical: spacing[3] },
});
