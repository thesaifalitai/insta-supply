import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  type PressableProps,
  Text as RNText,
  TextInput,
  type StyleProp,
  StyleSheet,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';

import { colors, fonts, fontSize, radius, shadows, sizes, spacing } from '@/theme';

// ─── Text ────────────────────────────────────────────────────────────────────

const FONT_BY_WEIGHT: Record<string, string> = {
  normal: fonts.regular,
  '400': fonts.regular,
  '500': fonts.medium,
  '600': fonts.semibold,
  bold: fonts.bold,
  '700': fonts.bold,
  '800': fonts.extraBold,
  '900': fonts.extraBold,
};

/** Picks the Inter file for the requested weight, so bold text is the real bold face. */
function fontFor(style: StyleProp<TextStyle>): TextStyle {
  const flat = StyleSheet.flatten(style) ?? {};
  if (flat.fontFamily) return {};
  const weight = String(flat.fontWeight ?? '400');
  return { fontFamily: FONT_BY_WEIGHT[weight] ?? fonts.regular, fontWeight: 'normal' };
}

/** The app's text: Inter, the theme's text colour, real weights. */
export function Text({ style, ...props }: TextProps) {
  return <RNText {...props} style={[styles.text, style, fontFor(style)]} />;
}

export const typography = StyleSheet.create({
  title: { fontSize: fontSize['2xl'], fontWeight: '700', color: colors.text.primary },
  heading: { fontSize: fontSize.lg, fontWeight: '600', color: colors.text.primary },
  label: { fontSize: fontSize.md, fontWeight: '600', color: colors.text.primary },
  body: { fontSize: fontSize.md },
  muted: { color: colors.text.secondary },
  caption: { fontSize: fontSize.xs, color: colors.text.muted },
  link: { color: colors.primary.main, fontWeight: '600' },
  struck: { color: colors.text.muted, textDecorationLine: 'line-through' },
});

// ─── Brand ───────────────────────────────────────────────────────────────────

const LOGO = require('../../assets/images/logo-mark.png');

/** The app's mark: a shopping bag with a lightning bolt, on a blue tile. */
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <Image
      source={LOGO}
      accessibilityIgnoresInvertColors
      style={{ width: size, height: size, borderRadius: size * 0.22 }}
    />
  );
}

/** The mark and the name together, for the sign-in screens. */
export function Lockup() {
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel="InstaSupply"
      style={styles.lockup}
    >
      <Logo size={sizes.logo} />
      <Text style={styles.wordmark}>
        Insta<Text style={[styles.wordmark, styles.wordmarkAccent]}>Supply</Text>
      </Text>
    </View>
  );
}

/** A screen title with the mark beside it, for each role's home screen. */
export function BrandTitle({ title }: { title: string }) {
  return (
    <View style={styles.brandTitle}>
      <Logo size={sizes.headerLogo} />
      <Text style={styles.brandTitleText}>{title}</Text>
    </View>
  );
}

// ─── Buttons ─────────────────────────────────────────────────────────────────

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  label,
  variant = 'primary',
  busy,
  disabled,
  style,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  variant?: ButtonVariant;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const off = Boolean(disabled || busy);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: Boolean(busy) }}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        buttonStyles[variant],
        pressed && !off && styles.pressed,
        off && (variant === 'secondary' ? styles.secondaryDisabled : styles.disabled),
        style,
      ]}
      {...props}
    >
      {busy ? (
        <ActivityIndicator
          color={variant === 'primary' ? colors.text.inverse : colors.primary.main}
        />
      ) : (
        <Text
          style={[
            styles.buttonText,
            buttonTextStyles[variant],
            off && variant === 'secondary' && styles.secondaryDisabledText,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** A text button for the navigation header. */
export function HeaderLink({
  label,
  style,
  ...props
}: Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={8}
      style={({ pressed }) => [styles.headerButton, pressed && styles.pressed, style]}
      {...props}
    >
      <Text style={styles.headerLink}>{label}</Text>
    </Pressable>
  );
}

// ─── Surfaces ────────────────────────────────────────────────────────────────

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** A card the whole of which opens something. */
export function PressableCard({
  children,
  style,
  ...props
}: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed, style]}
      {...props}
    >
      {children}
    </Pressable>
  );
}

export type Tone = 'info' | 'success' | 'warning' | 'error';

const TONE = {
  info: colors.primary,
  success: colors.success,
  warning: colors.warning,
  error: colors.error,
} as const;

/** A coloured notice: what is not coming, a failed refund, a form error. */
export function Banner({
  tone,
  title,
  children,
}: {
  tone: Tone;
  title?: string;
  children?: ReactNode;
}) {
  const palette = TONE[tone];
  return (
    <View
      accessibilityRole="alert"
      style={[styles.banner, { backgroundColor: palette.surface, borderLeftColor: palette.main }]}
    >
      {title ? <Text style={[typography.label, { color: palette.dark }]}>{title}</Text> : null}
      {typeof children === 'string' ? (
        <Text style={{ color: palette.dark }}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  // Order statuses
  pending_payment: 'warning',
  payment_failed: 'error',
  awaiting_shops: 'warning',
  awaiting_driver: 'warning',
  picking_up: 'info',
  out_for_delivery: 'info',
  delivered: 'success',
  delivery_failed: 'error',
  cancelled: 'error',
  // Part statuses
  pending: 'warning',
  accepted: 'success',
  rejected: 'error',
  timed_out: 'error',
  picked_up: 'success',
  pickup_failed: 'error',
  needs_recovery: 'warning',
  // Claim statuses
  open: 'warning',
  confirmed: 'success',
  auto_confirmed: 'success',
  needs_review: 'warning',
};

/** A small coloured pill. */
export function Pill({
  label,
  tone,
  capitalize,
}: {
  label: string;
  tone: Tone;
  capitalize?: boolean;
}) {
  const palette = TONE[tone];
  return (
    <View style={[styles.chip, { backgroundColor: palette.surface }]}>
      <Text style={[styles.chipText, { color: palette.dark }, capitalize && styles.capitalize]}>
        {label}
      </Text>
    </View>
  );
}

/** A pill naming a status, coloured by whether it is going well. */
export function StatusChip({ status }: { status: string }) {
  const words = status.replaceAll('_', ' ');
  const label = words.charAt(0).toUpperCase() + words.slice(1);
  return <Pill label={label} tone={STATUS_TONE[status] ?? 'info'} />;
}

// ─── Form and rows ───────────────────────────────────────────────────────────

export function Field({ label, style, ...props }: TextInputProps & { label?: string }) {
  const input = (
    <TextInput placeholderTextColor={colors.text.muted} style={[styles.field, style]} {...props} />
  );
  if (!label) return input;
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {input}
    </View>
  );
}

/** A label and an amount on one line. */
export function AmountRow({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  const text = bold ? typography.label : typography.muted;
  return (
    <View style={styles.amountRow}>
      <Text style={[text, styles.amountLabel]}>{label}</Text>
      <Text style={text}>{value}</Text>
    </View>
  );
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function EmptyState({ children }: { children: string }) {
  return <Text style={styles.empty}>{children}</Text>;
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const buttonStyles = StyleSheet.create({
  primary: { backgroundColor: colors.primary.main },
  secondary: { backgroundColor: colors.background.card, borderColor: colors.border.strong },
  danger: { backgroundColor: colors.background.card, borderColor: colors.error.main },
  ghost: { backgroundColor: 'transparent' },
});

const buttonTextStyles = StyleSheet.create({
  primary: { color: colors.text.inverse },
  secondary: { color: colors.text.primary },
  danger: { color: colors.error.dark },
  ghost: { color: colors.error.dark },
});

const styles = StyleSheet.create({
  lockup: { alignItems: 'center', gap: spacing[3] },
  wordmark: { fontSize: fontSize['3xl'], fontWeight: '800', color: colors.text.primary },
  wordmarkAccent: { color: colors.primary.main },
  brandTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  brandTitleText: { fontSize: fontSize.lg, fontWeight: '600', color: colors.text.primary },
  text: { fontSize: fontSize.sm, color: colors.text.primary },
  button: {
    minHeight: sizes.control,
    paddingHorizontal: spacing[4],
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: fontSize.md, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
  secondaryDisabled: {
    backgroundColor: colors.background.muted,
    borderColor: colors.border.default,
  },
  secondaryDisabledText: { color: colors.text.secondary },
  headerButton: {
    minHeight: sizes.control,
    justifyContent: 'center',
    paddingHorizontal: spacing[1],
  },
  headerLink: { fontSize: fontSize.md, fontWeight: '600', color: colors.primary.main },
  card: {
    backgroundColor: colors.background.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border.default,
    padding: spacing[4],
    gap: spacing[2],
    ...shadows.card,
  },
  cardPressed: { backgroundColor: colors.background.muted },
  banner: { borderRadius: radius.md, borderLeftWidth: 4, padding: spacing[3], gap: spacing[1] },
  chip: {
    alignSelf: 'flex-start',
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
  },
  chipText: { fontSize: fontSize.xs, fontWeight: '600' },
  capitalize: { textTransform: 'capitalize' },
  fieldGroup: { gap: spacing[1] },
  fieldLabel: { fontSize: fontSize.xs, fontWeight: '600', color: colors.text.secondary },
  field: {
    minHeight: sizes.control,
    borderWidth: 1,
    borderColor: colors.border.strong,
    borderRadius: radius.md,
    backgroundColor: colors.background.card,
    paddingHorizontal: spacing[3],
    fontSize: fontSize.md,
    fontFamily: fonts.regular,
    color: colors.text.primary,
  },
  divider: { height: 1, backgroundColor: colors.border.default, marginVertical: spacing[1] },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing[2],
  },
  amountLabel: { flex: 1 },
  empty: {
    textAlign: 'center',
    color: colors.text.muted,
    marginTop: spacing[8],
    fontSize: fontSize.md,
  },
});

/** Header and background shared by every stack in the app. */
export const stackOptions = {
  headerTitleAlign: 'center',
  headerTitleStyle: {
    fontFamily: fonts.semibold,
    fontSize: fontSize.lg,
    color: colors.text.primary,
  },
  headerStyle: { backgroundColor: colors.background.card },
  headerTintColor: colors.primary.main,
  contentStyle: { backgroundColor: colors.background.screen },
} as const;
