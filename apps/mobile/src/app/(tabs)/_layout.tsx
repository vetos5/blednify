import { TopTabs } from 'expo-router/js-top-tabs';
import type { ReactNode } from 'react';
import { Platform, useWindowDimensions, type ViewStyle } from 'react-native';
import { useStore } from 'zustand';

import { ChromeHost, useChromeStyle } from '@/ui/chrome';
import { DeckTabBar } from '@/ui/components/Deck';
import { PageFrame } from '@/ui/components/PageFrame';
import { FloatingTabs, TabBar, TabBarBridge } from '@/ui/components/TabBar';
import { isDocked } from '@/ui/chrome-geometry';
import { useIsWide } from '@/ui/layout';
import { useRootTop } from '@/ui/nav';
import { tabsStore } from '@/ui/tab-position';
import { isIosWeb } from '@/ui/platform';
import { useColors } from '@/ui/theme';
import { TvFocusScope } from '@/ui/tv/FocusScope';
import { isTv } from '@/ui/tv/tv';

/** Web: the strip of pages slides on its own GPU layer, so a tab switch moves pixels instead of repainting the pages. */
const PAGER_STYLE = Platform.OS === 'web' ? ({ willChange: 'transform' } as ViewStyle) : undefined;

/** Home's and the Library's grids take more of a tablet than a page of rows does. */
const TAB_MAX_WIDTH = 1200;

/**
 * The bottom tabs are a native pager (react-native-pager-view) with the tab bar docked at the
 * bottom: the neighbouring tab follows the finger and the swipe settles on the UI thread.
 */
export default function TabsLayout() {
  const bg = useColors().bg;
  const { width } = useWindowDimensions();
  // Wide layout: the sidebar navigates and the player bar plays, so no tab bar and no swiping between tabs.
  const wide = useIsWide();
  // iPhone/iPad web: iOS apps switch tabs with the tab bar only, instantly. A swipe there also ran in pager order
  // (Home -> Search -> Library) while Liquid Glass shows Search apart on the right, and dragged the Library's band.
  // A TV has no swipes: the rail navigates.
  const paged = !wide && !isIosWeb && !isTv;
  // Floating styles draw their pills over the pager (see ChromeHost); the tab bar slot only reports state.
  const chrome = useChromeStyle();
  const floating = !isDocked(chrome);
  return (
    <ChromeHost overlay={floating ? <FloatingTabs /> : null}>
      <TopTabs
        tabBarPosition="bottom"
        initialLayout={{ width }}
        pagerStyle={PAGER_STYLE}
        tabBar={wide ? () => null : floating || isTv ? (props) => <TabBarBridge {...props} /> : chrome === 'deck' ? (props) => <DeckTabBar {...props} /> : (props) => <TabBar {...props} />}
        screenOptions={{ sceneStyle: { backgroundColor: bg }, swipeEnabled: paged, animationEnabled: paged }}
        screenLayout={({ children, route }) => (
          <PageFrame max={TAB_MAX_WIDTH}>{isTv ? <TvTab name={route.name}>{children}</TvTab> : children}</PageFrame>
        )}>
        <TopTabs.Screen name="index" options={{ title: 'Home' }} />
        <TopTabs.Screen name="search" options={{ title: 'Search' }} />
        <TopTabs.Screen name="library" options={{ title: 'Library' }} />
      </TopTabs>
    </ChromeHost>
  );
}

/** A tab page on TV: the one showing takes the focus, the ones off to the side can't. */
function TvTab({ name, children }: { name: string; children: ReactNode }) {
  const top = useRootTop();
  const shown = useStore(tabsStore, (s) => s.names[s.index] ?? 'index');
  return <TvFocusScope active={top === '(tabs)' && shown === name}>{children}</TvFocusScope>;
}
