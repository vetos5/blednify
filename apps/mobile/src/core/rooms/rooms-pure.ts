export const ROOMS_VERSION = 1;
export type RoomEntry = { id: string; addedBy: string };
export type Timeline = { queue: RoomEntry[]; index: number; positionMs: number; at: number; playing: boolean; revision: number };
export type Snapshot = {
  type: 'state'; code: string; host: string; everyone: boolean; state: Timeline; members: { id: string; name: string }[];
};
export type ClockSample = { sent: number; received: number; server: number };
export type RoomAction =
  | { type: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'finish' | 'localPause' | 'unsupported' }
  | { type: 'seek'; ms: number }
  | { type: 'jump' | 'remove'; index: number }
  | { type: 'move'; from: number; to: number }
  | { type: 'replace' | 'add' | 'insert'; ids: (string | null)[]; index?: number };

export function clockOffset(samples: ClockSample[]): number {
  let best: ClockSample | undefined;
  for (const sample of samples) {
    const rtt = sample.received - sample.sent;
    if (rtt >= 0 && (!best || rtt < best.received - best.sent)) best = sample;
  }
  return best ? best.server - (best.sent + best.received) / 2 : 0;
}

export function roomPosition(state: Timeline, serverNow: number, nudge = 0): number {
  return Math.max(0, state.positionMs + (state.playing ? Math.max(0, serverNow - state.at + nudge) : 0));
}

export function driftCorrection(deltaMs: number, seekable: boolean, seekOnly = false): { rate: number; seek: boolean } {
  if (Math.abs(deltaMs) < 40) return { rate: 1, seek: false };
  if (seekOnly) return { rate: 1, seek: seekable };
  if (Math.abs(deltaMs) > 1000 && seekable) return { rate: 1, seek: true };
  return { rate: 1 + Math.max(-0.025, Math.min(0.025, deltaMs / 8500)), seek: false };
}
