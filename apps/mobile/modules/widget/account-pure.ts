import { normalizeServerUrl } from '../../src/core/hosts';

type Connection = {
  serverUrl: string;
  serverKind: string;
  accessToken: string;
  subsonic: { user: string } | null;
  jellyfin: { userId: string } | null;
};

export function changedWidgetAccount(current: Connection, previous: Connection): boolean {
  return normalizeServerUrl(current.serverUrl) !== normalizeServerUrl(previous.serverUrl)
    || current.serverKind !== previous.serverKind
    || current.subsonic?.user !== previous.subsonic?.user
    || current.jellyfin?.userId !== previous.jellyfin?.userId
    || (!!previous.accessToken && current.accessToken !== previous.accessToken);
}
