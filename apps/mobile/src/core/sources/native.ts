import type { StorageEntry } from './storage-pure';

type Result = { entries?: StorageEntry[]; xml?: string; url?: string; error?: string };
export type NetFilesNative = {
  configure(id: string, protocol: string, address: string, port: number, share: string, user: string, password: string, allowHttp: boolean): void;
  remove(id: string): void;
  forget(id: string): void;
  list(id: string, path: string): Promise<Result>;
  url(id: string, fileId: string, path: string, size: number, modified: number, mime: string): string;
  addListener(event: 'reachability', listener: (event: { id: string; online: boolean }) => void): { remove(): void };
};

export const netFiles: NetFilesNative | null = null;
