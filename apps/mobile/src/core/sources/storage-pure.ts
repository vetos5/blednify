import { DOMParser, type Element } from '@xmldom/xmldom';

export type NetworkFile = { source: string; path: string; modified: number; lyrics?: string };
export type StorageSource = {
  id: string;
  name: string;
  protocol: 'smb' | 'dav';
  address: string;
  port: number;
  share: string;
  folder: string;
  user: string;
  allowHttp: boolean;
};
export type StorageEntry = { name: string; size: number; modified: number; directory: boolean; etag?: string };

export function pathParts(path: string): string[] {
  if (!path) return [];
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\\0]/.test(part))) {
    throw new Error('Enter a folder path inside the share.');
  }
  return parts;
}

export function davUrl(base: string, path: string, directory = false): string {
  return base.replace(/\/+$/, '') + '/' + pathParts(path).map(encodeURIComponent).join('/') + (path && directory ? '/' : '');
}

export function sourceSettings(source: StorageSource): StorageSource {
  const address = source.address.trim();
  const folder = source.folder.trim().replace(/^\/+|\/+$/g, '');
  pathParts(folder);
  let host = address;
  const share = source.share.trim();
  if (source.protocol === 'dav') {
    if (!/^https?:\/\/[^/]+/i.test(address) || /[\s\\?#]/.test(address)) throw new Error('Enter a WebDAV URL starting with https:// or http://.');
    const url = new URL(address);
    if (url.username || url.password) throw new Error('Enter the username and password in their own fields.');
    if (url.protocol === 'http:' && !source.allowHttp) throw new Error('Confirm unencrypted WebDAV first.');
  } else {
    if (!/^(?:[\w.-]+|\[?[a-f0-9]*:[a-f0-9:]+\]?)$/i.test(address)) throw new Error('Enter the SMB host name or IP address.');
    if (!share || /[/\\\0]/.test(share) || share === '.' || share === '..') throw new Error('Enter the SMB share name.');
    if (!Number.isInteger(source.port) || source.port < 1 || source.port > 65535) throw new Error('Enter an SMB port from 1 to 65535.');
    host = address.replace(/^\[|\]$/g, '');
  }
  return {
    id: source.id, name: source.name.trim() || address, protocol: source.protocol, address: host,
    port: source.port, share, folder, user: source.user.trim(), allowHttp: source.allowHttp,
  };
}

const children = (node: Element, local: string) =>
  Array.from(node.childNodes).filter((child): child is Element =>
    child.nodeType === 1 && (child as Element).namespaceURI === 'DAV:' && (child as Element).localName === local);

const value = (node: Element, local: string) => children(node, local)[0]?.textContent?.trim() ?? '';

/** Depth 1 only. Ignore self and child URLs outside the requested origin or directory. */
export function parseDavList(xml: string, requestUrl: string): StorageEntry[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('invalid-dav');
  const document = new DOMParser({ onError: () => { throw new Error('invalid-dav'); } }).parseFromString(xml, 'application/xml');
  const root = document.documentElement;
  if (root?.namespaceURI !== 'DAV:' || root.localName !== 'multistatus') throw new Error('invalid-dav');
  const requested = new URL(requestUrl);
  const parts = (url: URL) => url.pathname.replace(/^\/|\/$/g, '').split('/').filter(Boolean).map(decodeURIComponent);
  const parent = parts(requested);
  const entries = new Map<string, StorageEntry>();
  let listedSelf = false;
  for (const response of children(root, 'response')) {
    const href = value(response, 'href');
    if (!href) continue;
    let target: string[];
    try {
      const url = new URL(href, requestUrl);
      if (url.origin !== requested.origin || url.username || url.password || url.search || url.hash) continue;
      target = parts(url);
    } catch { continue; }
    if (parent.some((part, i) => target[i] !== part)) continue;
    if (target.length < parent.length || target.length > parent.length + 1) continue;
    const props = children(response, 'propstat').flatMap((stat) =>
      /\s2\d\d(?:\s|$)/.test(value(stat, 'status')) ? children(stat, 'prop') : []);
    if (!props.length) throw new Error('invalid-dav');
    const directory = props.some((prop) => children(prop, 'resourcetype').some((type) => children(type, 'collection').length > 0));
    if (target.length === parent.length) {
      listedSelf = directory;
      continue;
    }
    const name = target[target.length - 1];
    if (!name || /[/\\\0]/.test(name) || name === '.' || name === '..') continue;
    const property = (local: string) => props.map((prop) => value(prop, local)).find(Boolean);
    const size = Number(property('getcontentlength') ?? 0);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('invalid-dav');
    entries.set(name, {
      name, directory, size, modified: Date.parse(property('getlastmodified') ?? '') || 0,
      etag: property('getetag'),
    });
  }
  if (!listedSelf) throw new Error('invalid-dav');
  return [...entries.values()];
}

export function errorMessage(code: string): string {
  switch (code) {
    case 'auth': return 'Access denied. Check the username, password, and folder permissions.';
    case 'host': return 'Host not found. Check the address and your network.';
    case 'missing': return 'Share or folder not found.';
    case 'certificate': return 'The server’s HTTPS certificate could not be verified.';
    case 'timeout': return 'The server took too long to respond.';
    case 'cleartext': return 'Unencrypted WebDAV needs a local network address.';
    case 'range': return 'This WebDAV server did not return a seekable file.';
    case 'large': return 'This directory is too large to list. Choose a smaller folder.';
    case 'invalid-dav': return 'The server did not return a WebDAV directory listing.';
    default: return 'Could not reach network storage. Check the server and your connection.';
  }
}

export const fileStamp = (file: StorageEntry | undefined) =>
  file ? [file.name, file.size, file.modified, file.etag ?? ''] : null;

export function scanDiff<T extends { id: string; fingerprint: string }>(
  previous: ReadonlyMap<string, T>, listed: readonly { id: string; fingerprint: string }[],
) {
  const found = new Set(listed.map(({ id }) => id));
  return {
    changed: listed.filter(({ id, fingerprint }) => previous.get(id)?.fingerprint !== fingerprint).map(({ id }) => id),
    removed: [...previous.keys()].filter((id) => !found.has(id)),
  };
}

export const isNetworkId = (id: string) => id.startsWith('nas-');

export function networkFileFromRow(file: string): NetworkFile | undefined {
  return file.startsWith('network:') ? JSON.parse(file.slice(8)) as NetworkFile : undefined;
}
