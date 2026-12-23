import type { MaterialTopTabBarProps } from 'expo-router/js-top-tabs';
import { useEffect } from 'react';
import { Animated } from 'react-native';
import { create, useStore } from 'zustand';

/**
 * The floating pills are drawn over the pager from outside it (glass has to be a sibling of what it
 * blurs), so the navigator hands its state across: `TabBarBridge` sits in the `tabBar` slot and publishes.
 * `position` is the pager's live scroll position (driven natively), so the pill follows the finger
 * mid-swipe instead of waiting for the page to settle.
 */
export type TabPosition = Animated.AnimatedInterpolation<number>;
export const tabsStore = create<{ names: readonly string[]; keys: readonly string[]; position: TabPosition; index: number; jumpTo: (key: string) => void }>(() => ({
  names: [],
  keys: [],
  position: new Animated.Value(0).interpolate({ inputRange: [0, 1], outputRange: [0, 1] }),
  index: 0,
  jumpTo: () => {},
}));

/** Hands the navigator's state to `tabsStore`. Every tab bar calls it, docked ones too: tiny Bled follows the swipe with it. */
export function usePublishTabs({ state, position, jumpTo }: Pick<MaterialTopTabBarProps, 'state' | 'position' | 'jumpTo'>): void {
  const { routes, index } = state;
  useEffect(() => {
    tabsStore.setState({ names: routes.map((r) => r.name), keys: routes.map((r) => r.key), position, jumpTo, index });
  }, [routes, position, jumpTo, index]);
}

/**
 * The pager's live position and where the tab `name` sits in it (-1 before the pager has published, or with no such
 * tab), for page content that has to track a swipe as it happens; `focused` once the pager has settled on it.
 */
export function useTabPosition(name: string): { position: TabPosition; index: number; focused: boolean } {
  const position = useStore(tabsStore, (s) => s.position);
  const index = useStore(tabsStore, (s) => s.names.indexOf(name));
  const focused = useStore(tabsStore, (s) => s.names[s.index] === name);
  return { position, index, focused };
}
