/**
 * Output level through the Web Audio API, for browsers that ignore `HTMLMediaElement.volume`: Safari on iPhone and iPad
 * reads it back as 1 and changes nothing, so normalisation, Loudness and the sleep timer's fade (all of them a volume)
 * had no effect in the iPhone web app. The shared <audio> element is routed once through a GainNode
 * (`createMediaElementSource`), and the level is the node's gain. Chrome, Firefox and desktop Safari keep using the
 * element's own volume: nothing changes there.
 *
 * Three traps, all handled here:
 * - A media element routed into the graph can never leave it, and a cross-origin source loaded without CORS comes out of a
 *   MediaElementSource as silence. So the element is routed only while its source is the page's own origin (the web app is
 *   hosted by the Blednify server); a Navidrome or Jellyfin on another address plays through the element's volume as before
 *   (no normalisation on the iPhone for those). Sources of other origins are loaded in CORS mode (audio.web.ts) either way.
 * - iOS mutes Web Audio on the ringer switch unless the page is in the "playback" audio session (`playbackSession`).
 * - iOS lets an AudioContext run only after a user gesture. The context is made and resumed by the first tap, long before a
 *   song needs a gain, and the element is routed only while that context is running; a context iOS interrupts (a call, the
 *   screen locking) is resumed as soon as the page can.
 */
import { ignoresMediaVolume } from '../normalize-pure';

type Ctx = AudioContext;
const AudioCtor = (): (new () => Ctx) | null =>
  typeof window === 'undefined' ? null : ((window as unknown as { AudioContext?: new () => Ctx; webkitAudioContext?: new () => Ctx }).AudioContext ?? (window as unknown as { webkitAudioContext?: new () => Ctx }).webkitAudioContext ?? null);

/** This browser ignores the element's volume (iPhone, iPad), so the graph is how a level is set. */
export const needsGainGraph = (): boolean => typeof navigator !== 'undefined' && ignoresMediaVolume(navigator.userAgent, navigator.maxTouchPoints);

/** Whether the page can set a level at all: the element's volume works, or Web Audio is there to do it. */
export const canSetLevel = (): boolean => !needsGainGraph() || AudioCtor() !== null;

let ctx: Ctx | null = null;
let gain: GainNode | null = null;

/**
 * Tells iOS this page plays music, so the ringer switch doesn't mute what goes through Web Audio (it would otherwise
 * treat it as a sound effect). `navigator.audioSession` (Safari 16.4+) is missing elsewhere, where this does nothing.
 */
function playbackSession(): void {
  try {
    const session = typeof navigator === 'undefined' ? undefined : (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== 'playback') session.type = 'playback';
  } catch {
    // Read-only or refused: the default session stays.
  }
}

function context(): Ctx | null {
  if (ctx) return ctx;
  const Ctor = AudioCtor();
  if (!Ctor) return null;
  playbackSession(); // before the context exists, so it starts in the playback session
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  // iOS interrupts a context (call, screen lock) and doesn't restart it by itself.
  ctx.addEventListener('statechange', () => {
    if (ctx && gain && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  });
  return ctx;
}

let armed = false;
let onRunning: (() => void) | null = null;
/** Called when the context starts running, so a song already playing unrouted is routed at once. */
export function onGraphReady(fn: () => void): void {
  onRunning = fn;
}

/**
 * Makes the context on the first tap, so it is running before any song needs a gain (see the header). Called at module
 * load and again from startup: the bundle evaluates this module only when something first reads it, which on a page
 * that hasn't touched the volume yet is after the tap that starts the first song.
 */
export function armGainGraph(): void {
  if (armed || typeof document === 'undefined' || !needsGainGraph() || !AudioCtor()) return;
  armed = true;
  const events = ['pointerdown', 'touchend', 'click', 'keydown'] as const;
  const unlock = () => {
    const c = context();
    void c?.resume().then(() => {
      if (c?.state !== 'running') return;
      for (const e of events) document.removeEventListener(e, unlock, true);
      onRunning?.();
    }).catch(() => undefined);
  };
  for (const e of events) document.addEventListener(e, unlock, true);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ctx && gain && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  });
}
armGainGraph();

/** Whether `uri` is on the page's own origin (what a MediaElementSource can play without CORS). */
export function sameOriginSource(uri: string): boolean {
  if (typeof location === 'undefined') return false;
  try {
    return new URL(uri, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

/**
 * Sets the output level (1 = unchanged) through the gain node when this browser needs it and the element can be routed;
 * false when the caller must set the element's volume instead. Once the element is routed this is always true, and the
 * element's own volume must then stay at 1 (the caller does that).
 */
export function setGraphLevel(el: HTMLMediaElement, level: number): boolean {
  if (!gain) {
    // Nothing to apply, no need to take the element over yet.
    if (level >= 1 || !needsGainGraph() || !sameOriginSource(el.currentSrc || el.src)) return false;
    const c = ctx;
    if (!c || c.state !== 'running') return false; // no gesture yet (see header)
    try {
      const source = c.createMediaElementSource(el);
      gain = c.createGain();
      source.connect(gain);
      gain.connect(c.destination);
    } catch {
      gain = null;
      return false;
    }
  }
  const c = ctx!;
  // A short ramp: the sleep fade changes the level every few hundred ms, and a step per tick would crackle.
  gain.gain.setTargetAtTime(Math.min(1, Math.max(0, level)), c.currentTime, 0.015);
  return true;
}

/** Test hook: where the level is now (the node's target), null when the element isn't routed. */
export const graphLevel = (): number | null => gain?.gain.value ?? null;
