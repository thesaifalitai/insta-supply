import { Feather } from '@expo/vector-icons';
import { type ComponentProps, type ReactNode, useState } from 'react';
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

import { colors, fonts, fontSize, radius, sizes, spacing } from '@/theme';

// ─── Icons ───────────────────────────────────────────────────────────────────

export type IconName = ComponentProps<typeof Feather>['name'];

/**
 * An outline glyph (Feather). Decorative: the words beside it carry the meaning,
 * so it is hidden from screen readers and from the accessible name.
 */
export function Icon({
  name,
  size = sizes.icon,
  color = colors.text.secondary,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return (
    <Feather
      name={name}
      size={size}
      color={color}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/** A blue outline glyph on a light blue tile, at the start of a list row. */
export function IconTile({ name }: { name: IconName }) {
  return (
    <View style={styles.iconTile}>
      <Icon name={name} size={sizes.iconGlyph} color={colors.primary.main} />
    </View>
  );
}

/** The inside of a row card: icon tile, title and subtitle, and a chevron. */
export function IconRow({
  icon,
  title,
  subtitle,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
}) {
  return (
    <View style={styles.iconRow}>
      <IconTile name={icon} />
      <View style={styles.iconRowText}>
        <Text style={typography.heading}>{title}</Text>
        {subtitle ? <Text style={typography.muted}>{subtitle}</Text> : null}
      </View>
      <Icon name="chevron-right" color={colors.text.muted} />
    </View>
  );
}

/** A card heading with a blue glyph in front of it. */
export function IconHeading({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <View style={styles.iconHeading}>
      <Icon name={icon} color={colors.primary.main} />
      <Text style={[typography.heading, styles.iconHeadingText]}>{children}</Text>
    </View>
  );
}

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
  icon,
  style,
  ...props
}: Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={8}
      style={({ pressed }) => [styles.headerButton, pressed && styles.pressed, style]}
      {...props}
    >
      <View style={styles.headerLinkRow}>
        {icon ? <Icon name={icon} size={sizes.iconSmall} color={colors.primary.main} /> : null}
        <Text style={styles.headerLink}>{label}</Text>
      </View>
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

const TONE_ICON: Record<Tone, IconName> = {
  info: 'info',
  success: 'check-circle',
  warning: 'alert-triangle',
  error: 'alert-circle',
};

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
      <View style={styles.bannerIcon}>
        <Icon name={TONE_ICON[tone]} size={sizes.iconSmall} color={palette.dark} />
      </View>
      <View style={styles.bannerBody}>
        {title ? <Text style={[typography.label, { color: palette.dark }]}>{title}</Text> : null}
        {typeof children === 'string' ? (
          <Text style={{ color: palette.dark }}>{children}</Text>
        ) : (
          children
        )}
      </View>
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
    <TextInput
      placeholderTextColor={colors.text.muted}
      style={[styles.field, props.multiline && styles.fieldMultiline, style]}
      {...props}
    />
  );
  if (!label) return input;
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {input}
    </View>
  );
}

/** A password input with a button at its end that shows or hides what was typed. */
export function PasswordField({ style, ...props }: Omit<TextInputProps, 'secureTextEntry'>) {
  const [shown, setShown] = useState(false);
  return (
    <View style={styles.passwordWrap}>
      <Field secureTextEntry={!shown} style={[styles.passwordInput, style]} {...props} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={shown ? 'Hide password' : 'Show password'}
        onPress={() => setShown((value) => !value)}
        style={({ pressed }) => [styles.passwordToggle, pressed && styles.pressed]}
      >
        <Icon name={shown ? 'eye-off' : 'eye'} />
      </Pressable>
    </View>
  );
}

/** A tick box with its label. */
export function Checkbox({
  checked,
  label,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & { checked: boolean; label: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}
      {...props}
    >
      <View style={[styles.checkBox, checked && styles.checkBoxOn]}>
        {checked ? (
          <Icon name="check" size={sizes.iconSmall - 2} color={colors.text.inverse} />
        ) : null}
      </View>
      <Text style={[typography.body, styles.checkLabel]}>{label}</Text>
    </Pressable>
  );
}

/** One option of a pick-one list: a radio mark, a title, an optional badge, and what it stands for. */
export function ChoiceRow({
  selected,
  title,
  badge,
  children,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  selected: boolean;
  title: string;
  badge?: string;
  children?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.choice,
        selected && styles.choiceSelected,
        pressed && styles.pressed,
      ]}
      {...props}
    >
      <Icon
        name={selected ? 'check-circle' : 'circle'}
        color={selected ? colors.primary.main : colors.text.muted}
      />
      <View style={styles.choiceBody}>
        <View style={styles.choiceTitle}>
          <Text style={typography.label}>{title}</Text>
          {badge ? <Pill label={badge} tone="info" /> : null}
        </View>
        {children}
      </View>
    </Pressable>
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

export function EmptyState({ children, icon = 'inbox' }: { children: string; icon?: IconName }) {
  return (
    <View style={styles.emptyBox}>
      <Icon name={icon} size={sizes.iconTile} color={colors.text.disabled} />
      <Text style={styles.empty}>{children}</Text>
    </View>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const buttonStyles = StyleSheet.create({
  primary: { backgroundColor: colors.primary.main },
  secondary: { backgroundColor: colors.background.control, borderColor: colors.border.strong },
  danger: { backgroundColor: colors.background.control, borderColor: colors.error.main },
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
  },
  cardPressed: { backgroundColor: colors.background.muted },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: radius.md,
    borderLeftWidth: 4,
    padding: spacing[3],
    gap: spacing[2],
  },
  bannerIcon: { paddingTop: 2 },
  bannerBody: { flex: 1, gap: spacing[1] },
  iconTile: {
    width: sizes.iconTile,
    height: sizes.iconTile,
    borderRadius: radius.md,
    backgroundColor: colors.primary.tint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  iconRowText: { flex: 1, gap: spacing[1] },
  iconHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  iconHeadingText: { flex: 1 },
  headerLinkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[1] },
  emptyBox: { alignItems: 'center', gap: spacing[3], paddingVertical: spacing[8] },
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
    backgroundColor: colors.background.control,
    paddingHorizontal: spacing[3],
    fontSize: fontSize.md,
    fontFamily: fonts.regular,
    color: colors.text.primary,
  },
  passwordWrap: { justifyContent: 'center' },
  /** Room at the end of the input for the show or hide button. */
  passwordInput: { paddingRight: sizes.control },
  passwordToggle: {
    position: 'absolute',
    right: 0,
    width: sizes.control,
    height: sizes.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /** Taller than one line, for notes. */
  fieldMultiline: {
    minHeight: sizes.control * 2,
    paddingVertical: spacing[3],
    textAlignVertical: 'top',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: sizes.control,
  },
  checkBox: {
    width: sizes.checkbox,
    height: sizes.checkbox,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border.strong,
    backgroundColor: colors.background.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxOn: { borderColor: colors.primary.dark, backgroundColor: colors.primary.main },
  checkLabel: { flex: 1 },
  choice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[3],
    padding: spacing[3],
    borderWidth: 1,
    borderColor: colors.border.strong,
    borderRadius: radius.md,
    backgroundColor: colors.background.control,
  },
  choiceSelected: { borderColor: colors.primary.main, backgroundColor: colors.primary.surface },
  choiceBody: { flex: 1, gap: spacing[1] },
  choiceTitle: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing[2] },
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
  headerStyle: { backgroundColor: colors.background.screen },
  headerTintColor: colors.primary.main,
  contentStyle: { backgroundColor: colors.background.screen },
} as const;
