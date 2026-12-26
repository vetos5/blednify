/**
 * The TV side of the UI (modules/tv): whether this is one, and what its remote does. Everything here is inert on
 * phones, tablets and the web.
 */
import { requireOptionalNativeModule, type EventSubscription } from 'expo';
import { useEffect, useRef, useState } from 'react';
import { Platform, processColor } from 'react-native';

export const isTv = Platform.OS === 'android' && Platform.isTV;

/** What the app calls the thing it runs on. */
export const DEVICE = isTv ? 'TV' : 'phone';

/** `menu`, `left`, `leftUp`, …; `any` for every key press. */
export type TvKey = string;

type TvNative = {
  setup(color: number): void;
  setCaptured(keys: string[]): void;
  hasFilePicker(): boolean;
  startPairing(html: string): Promise<number>;
  answerPairing(id: number, status: number, body: string): void;
  stopPairing(): void;
  addListener(event: 'onKey', listener: (e: { key: TvKey; repeat: number }) => void): EventSubscription;
  addListener(event: 'onPair', listener: (e: { id: number; body: string }) => void): EventSubscription;
};

export const tvNative = isTv ? requireOptionalNativeModule<TvNative>('BlednifyTv') : null;

/** Hooks the window up (ring, keys) in the theme's accent. */
export function setupTv(accent: string): void {
  const color = processColor(accent);
  if (typeof color === 'number') tvNative?.setup(color | 0);
}

/** Phones always have a picker; most TVs have no files app at all. */
export const hasFilePicker: boolean = !isTv || tvNative?.hasFilePicker() === true;

const captures = new Map<symbol, string[]>();
const publish = () => tvNative?.setCaptured([...new Set([...captures.values()].flat())]);

/** While mounted (and `keys` isn't empty), these keys come to `useTvKeys` instead of moving the focus. */
export function useTvCapture(keys: readonly string[]): void {
  const wanted = keys.join();
  useEffect(() => {
    if (!tvNative || !wanted) return;
    const id = Symbol();
    captures.set(id, wanted.split(','));
    publish();
    return () => {
      captures.delete(id);
      publish();
    };
  }, [wanted]);
}

export function useTvKeys(handler: (key: TvKey, repeat: number) => void): void {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    const sub = tvNative?.addListener('onKey', (e) => latest.current(e.key, e.repeat));
    return () => sub?.remove();
  }, []);
}

const LEFT_RIGHT = ['left', 'right'];
const NONE: string[] = [];

/**
 * A slider driven by the remote: while focused, left and right change it (`onStep`, with the key's repeat count) and
 * don't move the focus away; `onRelease` comes when the key is let go. Spread `focusProps` on the slider's view.
 */
export function useTvAdjust(onStep: (direction: -1 | 1, repeat: number) => void, onRelease?: () => void) {
  const [focused, setFocused] = useState(false);
  useTvCapture(focused ? LEFT_RIGHT : NONE);
  useTvKeys((key, repeat) => {
    if (!focused) return;
    if (key === 'left') onStep(-1, repeat);
    else if (key === 'right') onStep(1, repeat);
    else if (key === 'leftUp' || key === 'rightUp') onRelease?.();
  });
  const focusProps = isTv ? { focusable: true, onFocus: () => setFocused(true), onBlur: () => setFocused(false) } : null;
  return { focused, focusProps };
}
