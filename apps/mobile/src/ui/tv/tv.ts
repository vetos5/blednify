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
/** A shared caption as a TV reads it: its own name for the device, and the remote's press and long press. */
export const forDevice = (text: string) =>
  isTv
    ? text
        .replace(/\bphone(s?)\b/g, 'TV$1')
        .replace(/\bLong-press\b/g, 'Hold OK on')
        .replace(/\blong-press\b/g, 'hold OK on')
        .replace(/\bTap\b/g, 'Press OK on')
        .replace(/\btap\b/g, 'press OK on')
    : text;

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
/** A fader takes OK; only once it has been pressed do up and down stop moving the focus. */
const FADER = ['select'];
const FADER_HELD = ['select', 'up', 'down'];
const NONE: string[] = [];

/**
 * A slider driven by the remote: while focused, left and right change it (`onStep`, with the key's repeat count) and
 * don't move the focus away; `onRelease` comes when the key is let go. Spread `focusProps` on the slider's view.
 * A `fader` (vertical) stands in a row, so left and right move between faders: OK takes hold of one (`held`), then up
 * and down change it until OK again.
 */
export function useTvAdjust(onStep: (direction: -1 | 1, repeat: number) => void, onRelease?: () => void, fader = false) {
  const [focused, setFocused] = useState(false);
  const [held, setHeld] = useState(false);
  useTvCapture(!focused ? NONE : !fader ? LEFT_RIGHT : held ? FADER_HELD : FADER);
  useTvKeys((key, repeat) => {
    if (!focused) return;
    if (fader && key === 'select') {
      if (repeat === 0) setHeld((on) => !on);
    } else if (key === (fader ? 'down' : 'left')) onStep(-1, repeat);
    else if (key === (fader ? 'up' : 'right')) onStep(1, repeat);
    else if (key === 'leftUp' || key === 'rightUp') onRelease?.();
  });
  const focusProps = isTv
    ? {
        focusable: true,
        onFocus: () => setFocused(true),
        onBlur: () => {
          setFocused(false);
          setHeld(false);
        },
      }
    : null;
  return { focused, held, focusProps };
}
