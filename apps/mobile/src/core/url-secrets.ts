// Pure (no native imports) so it is unit-tested (test/persisted-secrets.test.ts).
//
// A Subsonic (Navidrome) or Jellyfin server takes the login in every stream and cover URL (`t=`/`s=`, `ApiKey=`). Those
// URLs are rebuilt from the song's id on every read (core/tracks.ts `resolveTrack`), so nothing that is saved may hold
// one: a saved copy would keep a login the app has since replaced, and sit in the app's storage in plain text.

/** What a server song's saved `artworkUri` holds: only "this song has a cover" (the URL is rebuilt when read). */
export const REMOTE_ART_FLAG = 'art';

/** Query parameters that are a credential anywhere. */
const SECRET_PARAMS = /^(apikey|api_key|x-emby-token|access_token|token)$/i;
/** Subsonic's `u` (user), `t` (token) and `s` (salt): only on its own `/rest/` endpoints, where the letters mean that. */
const SUBSONIC_PARAMS = /^(u|t|s)$/;

/** `uri` without the credentials in its query; a URL without any comes back untouched. */
export function stripUrlSecrets(uri: string): string {
  const q = uri.indexOf('?');
  if (q < 0) return uri;
  const subsonic = /\/rest\//.test(uri.slice(0, q));
  const params = uri.slice(q + 1).split('&');
  const kept = params.filter((p) => {
    const name = p.split('=')[0]!;
    return p !== '' && !SECRET_PARAMS.test(name) && !(subsonic && SUBSONIC_PARAMS.test(name));
  });
  if (kept.length === params.length) return uri;
  const head = uri.slice(0, q);
  return kept.length ? `${head}?${kept.join('&')}` : head;
}

/**
 * The credential part of a server URL, ready to append: what `stripUrlSecrets` takes out (`ApiKey=…&api_key=…`, or
 * `u=…&t=…&s=…`). Empty when the URL carries none.
 */
export function urlSecretsOf(uri: string): string {
  const q = uri.indexOf('?');
  if (q < 0) return '';
  const subsonic = /\/rest\//.test(uri.slice(0, q));
  return uri
    .slice(q + 1)
    .split('&')
    .filter((p) => {
      const name = p.split('=')[0]!;
      return SECRET_PARAMS.test(name) || (subsonic && SUBSONIC_PARAMS.test(name));
    })
    .join('&');
}

/** Whether saved text (a track's JSON, the search history) still holds a login in a URL. Used to scrub what an older version wrote. */
export function containsUrlSecret(text: string): boolean {
  return /[?&](?:apikey|api_key|x-emby-token|access_token|token)=/i.test(text) || /\/rest\/[^"\s]*[?&](?:t|s)=/.test(text);
}
