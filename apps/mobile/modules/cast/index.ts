import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export type CastDevice = { id: string; name: string; model: string };
type Controls = { command: string; position: number };
type Events = {
  castMessage: { channel: string; json: string };
  castDevices: { devices: CastDevice[] };
  castLost: undefined;
  castDiscoveryError: undefined;
  castControl: Controls;
};
export type NativeCast = {
  addListener<K extends keyof Events>(event: K, callback: (event: Events[K]) => void): { remove(): void };
  requiresPermission(): boolean;
  discover(): void;
  stopDiscovery(): void;
  connect(id: string): Promise<{ session: string; name: string }>;
  resume(owner: string): Promise<{ session: string; name: string; status: string } | null>;
  forget(): void;
  disconnect(owner: string | null): Promise<void>;
  expose(uri: string, mime: string, headers: Record<string, string>): Promise<string>;
  revoke(url: string): void;
  load(json: string, seconds: number, playing: boolean): Promise<string>;
  command(command: string, value: number | null): Promise<string>;
  queueNext(json: string, remove: number | null): Promise<string>;
  removeNext(id: number): Promise<void>;
  surface(key: string, title: string, artist: string, duration: number, position: number, state: string, artwork: string | null): void;
};
export const nativeCast = Platform.OS === 'android' ? requireOptionalNativeModule<NativeCast>('BlednifyCast') : null;

