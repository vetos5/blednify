/**
 * Settings → Sound in the browser: speed on the <audio> element, the equalizer and spatial sound as Web Audio nodes in
 * the page's graph (gain-graph.web.ts, whose rules decide whether the element may be routed at all). The filters and
 * the headroom are the ones Android runs (sound-dsp-pure.ts).
 */
import { biquad, filtersOf, headroomPreampDb, SHELF_Q, spatialPeakDb, type Effects, type SpatialParams } from '../sound-dsp-pure';
import type { Filter } from '../sound-pure';
import { onGraphReady, retryEffects, setGraphEffects, type EffectChain } from './gain-graph.web';
import type { SoundConfig } from './sound-config';

const linear = (db: number) => 10 ** (db / 20);

function filterNode(c: AudioContext, f: Filter): AudioNode {
  // Web Audio's shelves have one fixed slope (our Q 0.707); any other one is run from the coefficients.
  if (f.type !== 'PK' && Math.abs(f.q - SHELF_Q) > 0.02) {
    const [b0, b1, b2, a1, a2] = biquad(f, c.sampleRate);
    return c.createIIRFilter([b0, b1, b2], [1, a1, a2]);
  }
  const node = c.createBiquadFilter();
  node.type = f.type === 'PK' ? 'peaking' : f.type === 'LSC' ? 'lowshelf' : 'highshelf';
  node.frequency.value = Math.min(f.fc, c.sampleRate / 2);
  node.gain.value = f.gain;
  if (f.type === 'PK') node.Q.value = f.q;
  return node;
}

function passNode(c: AudioContext, type: 'lowpass' | 'highpass', fc: number): BiquadFilterNode {
  const node = c.createBiquadFilter();
  node.type = type;
  node.frequency.value = fc;
  node.Q.value = 20 * Math.log10(SHELF_Q); // low- and high-pass take Q in dB
  return node;
}

const gainNode = (c: AudioContext, value: number): GainNode => {
  const g = c.createGain();
  g.gain.value = value;
  return g;
};

/** Connects each node to the next one and returns the last. */
const series = (first: AudioNode, ...rest: AudioNode[]): AudioNode => rest.reduce((a, b) => (a.connect(b), b), first);

/** The same stage as `processStereo`: M = (L+R)/2 is kept, S = (L−R)/2 is filtered and gets the late copy of M. */
function spatialNodes(c: AudioContext, from: AudioNode, p: SpatialParams): AudioNode {
  // A mono song must arrive on both channels, or the splitter leaves the right one silent.
  const stereo = c.createGain();
  stereo.channelCount = 2;
  stereo.channelCountMode = 'explicit';
  stereo.channelInterpretation = 'speakers';
  stereo.gain.value = linear(-spatialPeakDb(p, c.sampleRate));
  const split = c.createChannelSplitter(2);
  series(from, stereo, split);
  const mid = gainNode(c, 1);
  const side = gainNode(c, 1);
  for (const [channel, sign] of [
    [0, 1],
    [1, -1],
  ]) {
    const toMid = gainNode(c, 0.5);
    const toSide = gainNode(c, 0.5 * sign);
    split.connect(toMid, channel);
    split.connect(toSide, channel);
    toMid.connect(mid);
    toSide.connect(side);
  }
  const wide = gainNode(c, 1);
  series(side, ...p.side.map((f) => filterNode(c, f)), wide);
  const delay = c.createDelay(0.1);
  delay.delayTime.value = p.ambience.delayMs / 1000;
  series(mid, delay, passNode(c, 'highpass', p.ambience.highPass), passNode(c, 'lowpass', p.ambience.lowPass), gainNode(c, p.ambience.gain), wide);
  const merge = c.createChannelMerger(2);
  mid.connect(merge, 0, 0);
  mid.connect(merge, 0, 1);
  wide.connect(merge, 0, 0);
  const inverted = gainNode(c, -1);
  wide.connect(inverted);
  inverted.connect(merge, 0, 1);
  return merge;
}

function buildChain(c: AudioContext, fx: Effects): EffectChain {
  const input = gainNode(c, 1);
  let last: AudioNode = input;
  if (fx.curve) {
    last = series(last, gainNode(c, linear(headroomPreampDb(fx.curve, c.sampleRate))), ...filtersOf(fx.curve).map((f) => filterNode(c, f)));
  }
  if (fx.spatial) last = spatialNodes(c, last, fx.spatial);
  const output = gainNode(c, 1);
  last.connect(output);
  return { input, output };
}

let watched: HTMLMediaElement | null = null;

export function applyWebSound(el: HTMLAudioElement, config: SoundConfig): void {
  // `load()` puts the rate back to the default one, so both are set.
  el.defaultPlaybackRate = config.speed;
  el.playbackRate = config.speed;
  el.preservesPitch = config.keepPitch;
  (el as { webkitPreservesPitch?: boolean }).webkitPreservesPitch = config.keepPitch;
  if (watched !== el) {
    watched = el;
    // A new source may be the first one the element can be routed for (same origin), and the context may start late.
    el.addEventListener('loadstart', () => retryEffects(el));
    onGraphReady(() => retryEffects(el));
  }
  const fx = config.effects;
  setGraphEffects(el, fx ? { key: JSON.stringify(fx), build: (c) => buildChain(c, fx) } : null);
}
