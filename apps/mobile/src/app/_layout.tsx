import { RoomLinks } from '@/ui/components/player/RoomsSheet';
import { StartupFolderCheck } from '@/ui/components/LibraryImportActions';
import { View , Platform } from 'react-native';
import { Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { Fragment, useEffect, type ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CoreProvider } from '@/core';
import { perfMark } from '@/core/perf-mark';
import { ChromeHost } from '@/ui/chrome';
import { ActionSheetHost } from '@/ui/components/ActionSheet';
import { PageFrame } from '@/ui/components/PageFrame';
import { SelectionBars } from '@/ui/components/SelectionBars';
import { ToastHost } from '@/ui/components/Toast';
import { DesktopShell } from '@/ui/desktop/DesktopShell';
import { useWebChrome } from '@/ui/desktop/web-chrome';
import { useIsWide } from '@/ui/layout';
import { trackRootFocus, useIsRootTop, useRootTop } from '@/ui/nav';
import { makeStyles, navigationThemeFor, useColors } from '@/ui/theme';
import { TvFocusScope } from '@/ui/tv/FocusScope';
import { isTv } from '@/ui/tv/tv';
import { TvScreenInsets, TvShell } from '@/ui/tv/TvShell';

// Expo Router supplies zero insets on web. Measure CSS env(safe-area-inset-*) for the existing screen padding.
const SafeArea = Platform.OS === 'web' ? SafeAreaProvider : Fragment;

export default function RootLayout() {
  const styles = useStyles();
  const colors = useColors();
  const wide = useIsWide();
  useWebChrome();
  useEffect(() => perfMark('root-layout'), []);
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.bg);
  }, [colors.bg]);
  const stack = (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: styles.content, animation: wide ? 'fade' : 'ios_from_right' }}
      screenListeners={({ route }) => ({ focus: () => trackRootFocus(route.name, route.key) })}
      screenLayout={({ route, children }) => (
        <CoveredScreen name={route.name} routeKey={route.key}>
          {children}
        </CoveredScreen>
      )}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen
        name="player"
        options={{
          presentation: 'transparentModal',
          animation: wide ? 'fade' : 'slide_from_bottom',
          gestureEnabled: false,
          contentStyle: styles.transparent,
        }}
      />
      <Stack.Screen name="queue" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="lyrics" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="wrapped" options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
    </Stack>
  );
  return (
    <SafeArea>
      <GestureHandlerRootView style={styles.root}>
        <CoreProvider>
          <ThemeProvider value={navigationThemeFor(colors)}>
            <StatusBar style={colors.isLight ? 'dark' : 'light'} />
            {isTv ? (
              <TvShell overlays={<Overlays />}>
                <ChromeHost overlay={<SelectionBars />}>{stack}</ChromeHost>
              </TvShell>
            ) : (
              <>
                {wide ? (
                  <DesktopShell>{stack}</DesktopShell>
                ) : (
                  // Web landmark: screen readers can jump straight to the page content.
                  // The stack is the content of a ChromeHost so the selection bars, its overlay, have the page to blur (Expressive).
                  <View role="main" style={styles.root}>
                    <ChromeHost overlay={<SelectionBars />}>{stack}</ChromeHost>
                  </View>
                )}
                <Overlays />
              </>
            )}
          </ThemeProvider>
        </CoreProvider>
      </GestureHandlerRootView>
    </SafeArea>
  );
}

function Overlays() {
  return (
    <>
      <ActionSheetHost />
      <ToastHost />
      <StartupFolderCheck />
      <RoomLinks />
    </>
  );
}

/** Root-stack screens drawn see-through: what's under them stays mounted and on screen. */
const TRANSPARENT_OVER = new Set(['player']);

/** Routes that place their own content around a turned phone's side insets. */
const OWN_SIDES = new Set(['(tabs)', 'player', 'lyrics', 'wrapped', 'album/[id]', 'artist/[id]', 'playlist/[id]', 'mix/[id]', 'server-playlist/[id]']);
/** The widest a page of rows and settings grows on a tablet. */
const PAGE_MAX_WIDTH = 840;

/**
 * The player is a transparent modal, so the screen under it stays mounted and in the accessibility tree: TalkBack
 * could swipe from the player's controls into the Home grid behind it and play songs nobody can see. While a
 * see-through screen is on top, every other root screen is hidden from screen readers (iOS/web use aria-hidden;
 * screens under an opaque modal are detached natively already). `collapsable={false}`: the wrapper is layout-only until
 * it is hidden, so Android flattened it away and built it again as the player came and went; leaving the player for
 * another page ("Go to album", a link) then crashed in Fabric's mounting ("Unable to find parentView for tag").
 */
function CoveredScreen({ name, routeKey, children }: { name: string; routeKey: string; children: ReactNode }) {
  const styles = useStyles();
  const top = useRootTop();
  const covered = top !== name && TRANSPARENT_OVER.has(top);
  const onTop = useIsRootTop(name, routeKey);
  const page = OWN_SIDES.has(name) ? children : <PageFrame max={PAGE_MAX_WIDTH}>{children}</PageFrame>;
  return (
    <View style={styles.screen} collapsable={false} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} aria-hidden={covered}>
      {isTv ? (
        // The tabs' pages keep their own focus (see (tabs)/_layout): here they are only shut while covered.
        <TvScreenInsets route={name}>
          <TvFocusScope active={onTop} autoFocus={name !== '(tabs)'}>
            {page}
          </TvFocusScope>
        </TvScreenInsets>
      ) : (
        page
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  screen: { flex: 1 },
  root: { flex: 1, backgroundColor: colors.bg },
  content: { backgroundColor: colors.bg },
  transparent: { backgroundColor: 'transparent' },
}));
