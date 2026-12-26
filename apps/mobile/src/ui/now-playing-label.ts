import { language, msg, t } from '@/i18n';

/**
 * The mini player's spoken name. Native says what it is first ("Now playing: …"). On web the name has to start with
 * the visible text, title then artist, so voice control ("click Lurk") still matches what is on screen (WCAG 2.5.3);
 * the rest of it says what the bar is and what a tap does, which the visible text alone didn't.
 */
export function nowPlayingLabel(title: string, artist: string, web: boolean): string {
  return web ? t('{title}, {artist}. Now playing, open player', { title, artist }) : t('Now playing: {title} by {artist}. Open player', { title, artist });
}

/** What a song row adds after its title and artist: nothing, or whether it is the current song. */
export type RowPlayState = 0 | 1 | 2;
const ROW_STATE = ['', msg(', paused'), msg(', now playing')] as const;

/**
 * A song row's spoken name. Native: "Lurk by Ghost, now playing". On web the name starts with the visible title and
 * artist (WCAG 2.5.3) instead of being left to the row's text, which read "3 Lurk Ghost 4:12" (track number first,
 * the duration as a bare number) and dropped the playing state, since the playing bars are decorative.
 */
export function trackRowLabel(title: string, artist: string, state: RowPlayState, web: boolean): string {
  const suffix = state === 0 ? '' : t(ROW_STATE[state]);
  if (web) return `${title}, ${artist}${suffix}`;
  // Avoid a regex substitution per recycled row for the untranslated template.
  const name = language() === 'en' ? `${title} by ${artist}` : t('{title} by {artist}', { title, artist });
  return name + suffix;
}
