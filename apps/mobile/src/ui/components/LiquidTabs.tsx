import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Reanimated, { Extrapolation, interpolate, useAnimatedStyle, useDerivedValue, withSpring, type SharedValue } from 'react-native-reanimated';

import { ChromeSurface, usePillGeometry } from '../chrome';
import { shouldJumpToTab } from '../tab-focus';
import { useLiquidIndicator } from '../liquid';
import { makeStyles, useColors } from '../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { t } from '@/i18n';

/**
 * The navigation of Liquid Glass (iPhone/iPad web), in the proportions of iOS 26's Apple Music: a floating capsule of tabs with
 * the icon above a short label, the active tab in the accent colour inside a darker glass droplet that slides to the
 * tab you pick with a spring, and Search pulled out as its own round glass button at the trailing end. Web only.
 * The pager's position (`pos`, mirrored into a shared value by `FloatingTabs`) drives the droplet, like the other styles.
 */
export type LiquidTab = { name: string; label: string; icon: IconName; iconActive: IconName };

/** The route that leaves the capsule for its own round button. */
const SEARCH = 'search';

/** The droplet follows the pager with a spring that overshoots a hair, so it settles with a little life. */
const SPRING = { stiffness: 320, damping: 21, mass: 0.7 };
/** CSS spring for the press dip (overshooting cubic-bezier: Safari has no `linear()` easing guarantees). */
const PRESS_EASE = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
/** How the tab labels are set: Apple's tab bar uses one short word at about 10 pt. */
const LABEL_SIZE = 10.5;

const near = (v: number, index: number) => {
  'worklet';
  return Math.max(0, 1 - Math.abs(v - index));
};

export function LiquidTabBar({
  tabs,
  focused,
  pos,
  onPick,
}: {
  /** The pager's routes in order, with the faces of the ones the bar knows. */
  tabs: readonly (LiquidTab | null)[];
  focused: number;
  pos: SharedValue<number>;
  onPick: (index: number) => void;
}) {
  const styles = useStyles();
  const g = usePillGeometry();
  const inner = g.navHeight - g.navPad * 2;
  const [width, setWidth] = useState(0);
  // The capsule's tabs and where they sit in the pager (Search has left it).
  const capsule = useMemo(() => tabs.flatMap((tab, index) => (tab && tab.name !== SEARCH ? [{ tab, index }] : [])), [tabs]);
  const search = useMemo(() => {
    const index = tabs.findIndex((t) => t?.name === SEARCH);
    return index >= 0 && tabs[index] ? { tab: tabs[index] as LiquidTab, index } : null;
  }, [tabs]);
  const slot = capsule.length > 0 ? Math.max(0, (width - g.navPad * 2) / capsule.length) : 0;
  const indexes = useMemo(() => capsule.map((c) => c.index), [capsule]);

  // Spring-follow the pager; the lag behind it stretches the droplet like liquid being pulled along.
  const sprung = useDerivedValue(() => withSpring(pos.get(), SPRING));
  const drop = useAnimatedStyle(() => {
    const p = sprung.get();
    const x = indexes.length > 1 ? interpolate(p, indexes, indexes.map((_, i) => i * slot), Extrapolation.CLAMP) : 0;
    // On Search (not in the capsule) the droplet leaves; between two capsule tabs it stays.
    let shown = 0;
    for (const i of indexes) shown = Math.max(shown, near(p, i));
    const pull = Math.min(0.2, Math.abs(pos.get() - p) * 0.5);
    return { opacity: Math.min(1, shown * 1.6), transform: [{ translateX: x }, { scaleX: 1 + pull }, { scaleY: 1 - pull * 0.3 }] };
  });

  return (
    <View style={styles.row}>
      <ChromeSurface radius={g.navHeight / 2} style={[styles.capsule, { height: g.navHeight }]}>
        <View style={[styles.tabs, { paddingHorizontal: g.navPad }]} accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {slot > 0 ? <Droplet style={[{ left: g.navPad, top: g.navPad, width: slot, height: inner, borderRadius: inner / 2 }, drop]} /> : null}
          {capsule.map(({ tab, index }) => (
            <LiquidPress
              key={tab.name}
              label={t(tab.label)}
              selected={index === focused}
              onPress={() => shouldJumpToTab(focused, index) && onPick(index)}
              style={[styles.tab, { height: inner, borderRadius: inner / 2 }]}>
              <Face pos={pos} index={index} tab={tab} />
            </LiquidPress>
          ))}
        </View>
      </ChromeSurface>
      {search && g.searchSize ? (
        <ChromeSurface radius={g.searchSize / 2} style={{ width: g.searchSize, height: g.searchSize }}>
          <LiquidPress
            label={t(search.tab.label)}
            selected={search.index === focused}
            onPress={() => shouldJumpToTab(focused, search.index) && onPick(search.index)}
            style={[styles.searchButton, { borderRadius: g.searchSize / 2 }]}>
            <SearchDroplet pos={pos} index={search.index} inset={g.navPad} size={g.searchSize - g.navPad * 2} />
            <Face pos={pos} index={search.index} tab={search.tab} iconOnly />
          </LiquidPress>
        </ChromeSurface>
      ) : null}
    </View>
  );
}

/**
 * The tab bar folded (see chrome-minimize.ts): the active tab's icon alone in a round glass button. It sits beside the
 * mini player, which takes the rest of the row; tapping it unfolds the bar.
 */
export function MinimizedTab({ tab, onPress }: { tab: LiquidTab; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const g = usePillGeometry();
  return (
    <ChromeSurface radius={g.miniHeight / 2} style={{ width: g.miniHeight, height: g.miniHeight }}>
      <LiquidPress label={t('{tab}, show all tabs', { tab: t(tab.label) })} selected onPress={onPress} style={[styles.searchButton, { borderRadius: g.miniHeight / 2 }]}>
        <Icon name={tab.iconActive} size={24} color={colors.accentText} strokeWidth={2.4} />
      </LiquidPress>
    </ChromeSurface>
  );
}

function Droplet({ style }: { style: unknown }) {
  const styles = useStyles();
  const look = useLiquidIndicator();
  return <Reanimated.View pointerEvents="none" style={[styles.droplet, look.droplet, style as ViewStyle]} />;
}

/** Search's own droplet: it fills the round button while Search is the page. */
function SearchDroplet({ pos, index, inset, size }: { pos: SharedValue<number>; index: number; inset: number; size: number }) {
  const styles = useStyles();
  const look = useLiquidIndicator();
  const sprung = useDerivedValue(() => withSpring(near(pos.get(), index), SPRING));
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, sprung.get() * 1.4), transform: [{ scale: 0.7 + 0.3 * Math.min(1, sprung.get()) }] }));
  return <Reanimated.View pointerEvents="none" style={[styles.droplet, look.droplet, { left: inset, top: inset, width: size, height: size, borderRadius: size / 2 }, style]} />;
}

/** A press target that dips to .96 and brightens under the finger, then springs back. */
function LiquidPress({ label, selected, onPress, style, children }: { label: string; selected: boolean; onPress: () => void; style: unknown; children: ReactNode }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [style as ViewStyle, styles.press, pressed && styles.pressed]}>
      {({ pressed }) => (
        <>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.glow, pressed && styles.glowOn, { borderRadius: 999 }]} />
          {children}
        </>
      )}
    </Pressable>
  );
}

/** Icon above its label, in the text colour with the accent-coloured copy fading in over it as the tab becomes the page. */
function Face({ pos, index, tab, iconOnly }: { pos: SharedValue<number>; index: number; tab: LiquidTab; iconOnly?: boolean }) {
  const styles = useStyles();
  const colors = useColors();
  const off = useAnimatedStyle(() => ({ opacity: 1 - near(pos.get(), index) }));
  const on = useAnimatedStyle(() => ({ opacity: near(pos.get(), index) }));
  const content = (name: IconName, color: string, strokeWidth: number) => (
    <View style={styles.face}>
      <Icon name={name} size={iconOnly ? 24 : 23} color={color} strokeWidth={strokeWidth} />
      {iconOnly ? null : (
        <Text variant="micro" color={color} numberOfLines={1} style={styles.label} maxFontSizeMultiplier={1.2}>
          {t(tab.label)}
        </Text>
      )}
    </View>
  );
  return (
    <View style={styles.faceBox} pointerEvents="none">
      <Reanimated.View style={off}>{content(tab.iconActive, colors.text, 2.4)}</Reanimated.View>
      <Reanimated.View style={[StyleSheet.absoluteFill, styles.center, on]}>{content(tab.iconActive, colors.accentText, 2.4)}</Reanimated.View>
    </View>
  );
}

const web = (o: Record<string, string>) => o as unknown as ViewStyle;

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  capsule: { flex: 1 },
  tabs: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  searchButton: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  droplet: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  faceBox: { alignItems: 'center', justifyContent: 'center' },
  face: { alignItems: 'center', gap: 1 },
  label: { fontSize: LABEL_SIZE, lineHeight: 13, fontWeight: '600', letterSpacing: 0.1 },
  // A CSS transition takes its timing from the style it ends in: ease in fast under the finger, spring back slowly.
  press: web({ transitionProperty: 'transform', transitionDuration: '420ms', transitionTimingFunction: PRESS_EASE }),
  pressed: { transform: [{ scale: 0.96 }], ...web({ transitionDuration: '110ms', transitionTimingFunction: 'ease-out' }) },
  glow: web({ opacity: '0', backgroundColor: colors.isLight ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.14)', transitionProperty: 'opacity', transitionDuration: '300ms' }),
  glowOn: web({ opacity: '1', transitionDuration: '80ms' }),
}));
