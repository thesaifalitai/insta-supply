import Constants from 'expo-constants';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName, Text } from '@/components/ui';
import { type Role, signOut, useAuth } from '@/lib/auth';
import { colors, fontSize, radius, sizes, spacing } from '@/theme';

type MenuItem = { label: string; icon: IconName; href: Href };

/** Where each role can go. Navigation only: every screen here already exists. */
const MENU: Record<Role, MenuItem[]> = {
  customer: [
    { label: 'Shops', icon: 'shopping-bag', href: '/customer' },
    { label: 'My orders', icon: 'package', href: '/customer/orders' },
    { label: 'Cart', icon: 'shopping-cart', href: '/customer/cart' },
    { label: 'Addresses', icon: 'map-pin', href: '/customer/addresses' },
  ],
  shop: [
    { label: 'Orders', icon: 'inbox', href: '/shop' },
    { label: 'Money and claims', icon: 'dollar-sign', href: '/shop/money' },
  ],
  driver: [{ label: 'Jobs', icon: 'truck', href: '/driver' }],
};

const ROLE_LABEL: Record<Role, string> = { customer: 'Customer', shop: 'Shop', driver: 'Driver' };

const SLIDE_MS = 250;

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** The header's menu button: three lines that open the side menu. */
export function MenuButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open menu"
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}
      >
        <Icon name="menu" size={sizes.icon + 4} color={colors.text.primary} />
      </Pressable>
      <SideMenu open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** A blue panel from the left: who is signed in, where they can go, and Sign out. */
export function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, profile } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(width * 0.85, sizes.menuMaxWidth);
  const [slide] = useState(() => new Animated.Value(-sizes.menuMaxWidth));
  const [fade] = useState(() => new Animated.Value(0));
  // Stays mounted after `open` turns false, until the slide-out has finished.
  const [mounted, setMounted] = useState(false);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    if (open) {
      slide.setValue(-panelWidth);
      Animated.parallel([
        Animated.timing(slide, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: SLIDE_MS, useNativeDriver: true }),
      ]).start();
      return;
    }
    Animated.parallel([
      Animated.timing(slide, { toValue: -panelWidth, duration: SLIDE_MS, useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [open, mounted, panelWidth, slide, fade]);

  const role = profile?.role;
  const name = profile?.full_name ?? '';
  const items = role ? MENU[role] : [];

  const go = (href: Href) => {
    onClose();
    router.navigate(href);
  };

  return (
    <Modal transparent visible={mounted} animationType="none" onRequestClose={onClose}>
      <Animated.View style={[styles.scrim, { opacity: fade }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
          onPress={onClose}
        />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.panel,
          {
            width: panelWidth,
            paddingTop: insets.top + spacing[4],
            paddingBottom: insets.bottom + spacing[4],
            transform: [{ translateX: slide }],
          },
        ]}
      >
        <ScrollView contentContainerStyle={styles.content} bounces={false}>
          <View style={styles.profile}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials(name)}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <Icon name="x" color={colors.text.inverse} />
            </Pressable>
          </View>
          <View style={styles.who}>
            <Text style={styles.name}>{name}</Text>
            {session?.user.email ? <Text style={styles.sub}>{session.user.email}</Text> : null}
            {role ? (
              <View style={styles.roleChip}>
                <Text style={styles.roleText}>{ROLE_LABEL[role]}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.items}>
            {items.map((item, i) => (
              <View key={item.label}>
                {i > 0 ? <View style={styles.divider} /> : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => go(item.href)}
                  style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                >
                  <View style={styles.itemTile}>
                    <Icon name={item.icon} color={colors.text.inverse} />
                  </View>
                  <Text style={styles.itemLabel}>{item.label}</Text>
                  <Icon name="chevron-right" color={colors.text.inverse} />
                </Pressable>
              </View>
            ))}
          </View>

          <View style={styles.footer}>
            <Text style={styles.appName}>InstaSupply</Text>
            <Text style={styles.sub}>Version {Constants.expoConfig?.version ?? ''}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                void signOut();
              }}
              style={({ pressed }) => [styles.signOut, pressed && styles.pressed]}
            >
              <Icon name="log-out" color={colors.primary.main} />
              <Text style={styles.signOutText}>Sign out</Text>
            </Pressable>
          </View>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  menuButton: {
    minWidth: sizes.control,
    minHeight: sizes.control,
    justifyContent: 'center',
  },
  pressed: { opacity: 0.85 },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.overlay.scrim,
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.primary.main,
    borderTopRightRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
  },
  content: { flexGrow: 1, paddingHorizontal: spacing[5], gap: spacing[6] },
  profile: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  avatar: {
    width: sizes.avatar,
    height: sizes.avatar,
    borderRadius: radius.full,
    backgroundColor: colors.overlay.onBrandStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: fontSize['2xl'], fontWeight: '700', color: colors.text.inverse },
  close: {
    minWidth: sizes.control,
    minHeight: sizes.control,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
  },
  who: { gap: spacing[1] },
  name: { fontSize: fontSize.xl, fontWeight: '700', color: colors.text.inverse },
  sub: { fontSize: fontSize.sm, color: colors.text.inverse, opacity: 0.85 },
  roleChip: {
    alignSelf: 'flex-start',
    marginTop: spacing[1],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
    borderRadius: radius.full,
    backgroundColor: colors.overlay.onBrandStrong,
  },
  roleText: { fontSize: fontSize.xs, fontWeight: '600', color: colors.text.inverse },
  items: { gap: 0 },
  item: {
    minHeight: sizes.control + spacing[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
  },
  itemTile: {
    width: sizes.menuTile,
    height: sizes.menuTile,
    borderRadius: radius.md,
    backgroundColor: colors.overlay.onBrand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: { flex: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.text.inverse },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.overlay.onBrand,
    marginLeft: sizes.menuTile + spacing[3],
  },
  footer: { marginTop: 'auto', gap: spacing[1] },
  appName: { fontSize: fontSize.md, fontWeight: '700', color: colors.text.inverse },
  signOut: {
    marginTop: spacing[3],
    minHeight: sizes.control,
    borderRadius: radius.md,
    backgroundColor: colors.background.control,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
  },
  signOutText: { fontSize: fontSize.md, fontWeight: '600', color: colors.primary.main },
});
