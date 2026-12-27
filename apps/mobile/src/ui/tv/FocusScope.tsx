import { requireNativeView } from 'expo';
import type { ComponentType, ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { isTv } from './tv';

type ScopeProps = {
  /** Keeps the focus inside: sheets and dialogs. */
  trap?: boolean;
  /** False for a screen under another one, or a tab page off to the side: nothing in it can take the focus. */
  active?: boolean;
  /** Takes the focus when nothing else holds it (first focus, Back, a list that changed). */
  autoFocus?: boolean;
  /** Coming in from outside lands on the `tv-first` control, not on the last one (the rail). */
  enterPreferred?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

const NativeScope = isTv ? (requireNativeView('BlednifyTv') as ComponentType<ScopeProps & ViewProps>) : null;

/** `nativeID` of the control a screen starts on. */
export const TV_FIRST = 'tv-first';

/** See modules/tv (TvFocusScopeView). Phones and the web get their children unchanged. */
export function TvFocusScope({ trap = false, active = true, autoFocus = true, enterPreferred = false, style, children }: ScopeProps) {
  if (!NativeScope) return children;
  return (
    <NativeScope trap={trap} active={active} autoFocus={autoFocus} enterPreferred={enterPreferred} style={style ?? styles.fill} collapsable={false}>
      {children}
    </NativeScope>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
