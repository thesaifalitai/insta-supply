/**
 * Shared visual values. Every screen takes its colours, type, spacing and radii
 * from here; no screen writes a hex value or a raw font of its own.
 */

export const colors = {
  primary: {
    main: '#2563EB',
    light: '#4F83F0',
    dark: '#1D4ED8',
    surface: '#F0F4FF',
    /** The brand blue at 12% on white, behind an icon tile's glyph. */
    tint: '#E5ECFD',
  },
  success: { main: '#10B981', dark: '#047857', surface: '#ECFDF5' },
  warning: { main: '#F59E0B', dark: '#B45309', surface: '#FFFBEB' },
  error: { main: '#EF4444', dark: '#B91C1C', surface: '#FEF2F2' },
  /** White screens, light-grey cards with no shadow, white controls inside them. */
  background: { screen: '#FFFFFF', card: '#F8FAFC', control: '#FFFFFF', muted: '#F1F5F9' },
  text: {
    primary: '#0F172A',
    secondary: '#475569',
    muted: '#64748B',
    disabled: '#CBD5E1',
    inverse: '#FFFFFF',
  },
  border: { default: '#E5E7EB', strong: '#CBD5E1' },
  /** Layers over other colours: the dimmed screen behind the menu, white washes on blue. */
  overlay: {
    scrim: 'rgba(15, 23, 42, 0.45)',
    onBrand: 'rgba(255, 255, 255, 0.15)',
    onBrandStrong: 'rgba(255, 255, 255, 0.2)',
  },
} as const;

/** Font family per weight: Android cannot synthesise weights for a custom font. */
export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extraBold: 'Inter_800ExtraBold',
} as const;

export const fontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 20,
  '2xl': 24,
  '3xl': 28,
  display: 40,
} as const;

export const letterSpacing = {
  code: 8,
  codeInput: 6,
} as const;

/** 4px grid. */
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32 } as const;

export const radius = { sm: 4, md: 8, lg: 12, xl: 16, full: 9999 } as const;

export const sizes = {
  control: 48,
  logo: 64,
  headerLogo: 24,
  icon: 20,
  iconSmall: 16,
  iconTile: 44,
  iconGlyph: 22,
  avatar: 64,
  menuTile: 40,
  menuMaxWidth: 340,
  stepper: 40,
  stepDot: 24,
  checkbox: 20,
  mapHeight: 200,
  stepperCountMinWidth: 24,
} as const;

/** Padding and gap shared by every scrolling screen body. */
export const screen = { padding: spacing[4], gap: spacing[3] } as const;
